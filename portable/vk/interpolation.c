#ifdef TENON_COMPUTE
#include "interpolation.h"
#include "display.h"
#include "../src/review.h"
#include <string.h>

Interpolation sequence;

static LiveImage* image(unsigned slot) {
    LiveInterpolation* fg = &sequence.images;
    LiveImage* images[] = {&fg->backbuffer, &fg->hudless, &fg->output, &fg->alpha};
    return images[slot];
}

bool live_generation_init(void) {
    if (!neural.generation || neural.info)
        return true;
    unsigned w = live.settings.output_width, h = live.settings.output_height;
    if ((uint64_t)w * h > UINT32_MAX / 13)
        return false;
    sequence.pixels = w * h;
    unsigned planes = live.settings.alpha ? 4 : 3;
    for (unsigned i = 0; i < planes; ++i) {
        VkFormat format = i == 3 ? VK_FORMAT_R8_UNORM : VK_FORMAT_R8G8B8A8_UNORM;
        if (!live_allocate(image(i), &sequence.memory[i], format, w, h, i == 2))
            return false;
    }
    /** The optional readback plane sits between the two color inputs and the R8 HUD mask. */
    sequence.alpha_slot = port_vulkan_window && !port_review_path ? 2 : 3;
    unsigned bytes = sequence.pixels * (4 * sequence.alpha_slot + live.settings.alpha);
    return storage_create(&sequence.exchange, bytes,
                          VK_BUFFER_USAGE_TRANSFER_SRC_BIT | VK_BUFFER_USAGE_TRANSFER_DST_BIT,
                          false);
}

void live_generation_end(void) {
    display.retained = NULL;
    for (unsigned i = 0; i < 4; ++i)
        live_free_image(image(i), &sequence.memory[i]);
    storage_release(&sequence.exchange);
    sequence = (Interpolation){0};
}

static uint32_t rgba(uint32_t bgra) {
    return 0xff000000u | ((bgra & 255u) << 16) | (bgra & 0xff00u) | ((bgra >> 16) & 255u);
}

/** Preserve scene RGB as a separate input. The portable HUD already accumulates
 * coverage in the high byte for sprites, glyphs and translucent rectangles. */
void live_background(const uint32_t* data, unsigned pitch) {
    uint32_t* base = (uint32_t*)sequence.exchange.mapped + sequence.pixels;
    unsigned width = screen.width;
    for (int y = 0; y < screen.height; ++y) {
        uint32_t* row = screen.pixels + y * width;
        for (unsigned x = 0; x < width; ++x) {
            row[x] = data[x] & 0xffffffu;
            base[x] = rgba(data[x]);
        }
        data += pitch;
        base += width;
    }
    sequence.ready = neural.evaluations;
}

static void composite(void) {
    uint32_t* back = sequence.exchange.mapped;
    uint8_t* alpha =
        live.settings.alpha ? (uint8_t*)(back + sequence.alpha_slot * sequence.pixels) : NULL;
    unsigned covered = 0;
    for (unsigned i = 0; i < sequence.pixels; ++i) {
        uint32_t value = screen.pixels[i];
        if (alpha) {
            alpha[i] = (uint8_t)(value >> 24);
            covered += alpha[i] != 0;
        }
        screen.pixels[i] = value | 0xff000000u;
        back[i] = rgba(value);
    }
    neural.hud_alpha = alpha != NULL;
    neural.hud_pixels = covered;
}

static bool show(void) {
    uint32_t* result = (uint32_t*)sequence.exchange.mapped + 2 * sequence.pixels;
    uint32_t* original = screen.pixels;
    for (unsigned i = 0; i < sequence.pixels; ++i)
        result[i] = rgba(result[i]);
    screen.pixels = result;
    bool ok = port_present();
    screen.pixels = original;
    return ok;
}

static void wait_until(double deadline) {
    while (deadline - port_seconds() >= .0005)
        port_idle();
}

/** Never queue extra frames after a cut, pause, inspector view or lost frame.
 * A reset still feeds the real inputs to the feature to prime its history. */
bool live_interpolate(bool paused) {
    LiveInterpolation* fg = &sequence.images;
    neural.generated = neural.hud_pixels = 0;
    neural.hud_alpha = false;
    neural.generation_ms = 0;
    neural.multiplier = 1;
    if (!sequence.ready || sequence.ready == sequence.last)
        return true;
    double now = port_seconds();
    double dt = now - sequence.previous;
    uint64_t elapsed = dt > 0 && dt < 1 ? (uint64_t)(dt * 1e9) : 0;
    fg->serial = sequence.ready;
    bool reset =
        neural.reset || neural.interrupted || !sequence.last || sequence.last + 1 != fg->serial;
    neural.interrupted = false;
    sequence.last = fg->serial;
    unsigned factor = neural.generation > 0 ? (unsigned)neural.generation : 0;
    if (!factor && (reset || !sequence.hz || fg->serial % 60 == 1))
        sequence.hz = neural.frame_target ? neural.frame_target : port_display_rate();
    factor = cadence_plan(&sequence.cadence, factor, neural.frame_limit, sequence.hz, elapsed,
                          paused || neural.interpolation_paused, &reset);
    composite();
    if (factor == 1) {
        sequence.previous = now;
        return true;
    }
    fg->reset = reset;
    fg->count = factor - 1;
    neural.multiplier = factor;
    double slot = cadence_slot(factor, sequence.hz, elapsed) * 1e-9;
    for (fg->index = 1; fg->index <= fg->count; ++fg->index) {
        if (port_vulkan_window && !fg->reset)
            wait_until(now + slot * (fg->index - 1));
        double start = port_seconds();
        if (!live_intermediate())
            return false;
        neural.generation_ms += (port_seconds() - start) * 1000;
        if (fg->reset || (port_vulkan_window && !display.delivered))
            continue;
        const uint32_t* pixels = (const uint32_t*)sequence.exchange.mapped + 2 * sequence.pixels;
        if (port_review_sample && !port_review_insert(fg->index, fg->count, pixels))
            return false;
        if (!port_vulkan_window) {
            wait_until(now + slot * (fg->index - 1));
            if (!show())
                return false;
        }
        ++neural.generated;
        ++neural.total_generated;
    }
    /** The backbuffer already contains the real HUD. Reuse its device image
     * when the CPU debug overlay will not add another pass. */
    if (port_vulkan_window && !port_debug)
        display.retained = &fg->backbuffer;
    if (!fg->reset)
        wait_until(now + slot * fg->count);
    if (getenv("TENON_NGX_TRACE"))
        fprintf(stderr, "Tenon NGX: real=%llu factor=%u generated=%u reset=%u\n",
                (unsigned long long)fg->serial, factor, neural.generated, fg->reset);
    sequence.previous = port_seconds();
    return true;
}
#endif
