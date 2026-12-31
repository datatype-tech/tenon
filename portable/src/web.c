#include "gpu.h"
#include "render.h"
#include "../../native/pages.h"
#include "../../native/assets/tile_probe.h"
#include "../../native/assets/page_pressure.h"
#include "../../native/regions.h"
#include "player.h"
#include "draw.h"
#include "sound.h"
#include <stddef.h>
#include <stdio.h>
#define HOST(name) __attribute__((import_module("tenon"), import_name(#name)))
HOST(open)
extern int browser_open(const char* title, int32_t* options, int count);
HOST(rumble)
extern int browser_rumble(int low, int high, int ms);
int32_t tenon_platform_rumble(int32_t low, int32_t high, int32_t ms) {
    return browser_rumble(low, high, ms);
}
HOST(pad)
extern int browser_pad(int kind, int mask, const char* mark, const char* label);
HOST(graphics)
extern int browser_graphics(void);
__attribute__((export_name("tenon_shader"))) const char* port_shader(void) {
    return port_kernel;
}
__attribute__((export_name("tenon_page_metric"))) double port_page_metric(int32_t key) {
    if (key >= 60 && key <= 63)
        return (double)tenon_regions_total(key - 35);
    if (key >= 50 && key <= 56)
        return (double)tenon_regions_total(key - 32);
    if (key == 44 || key == 45)
        return (double)tenon_regions_total(key - 28);
    if (key >= 32)
        return view.atlas ? (double)tenon_texture_metric(view.atlas, key - (key >= 57   ? 41
                                                                            : key >= 46 ? 34
                                                                                        : 32))
                          : 0;
    return (double)(key < 16 ? tenon_pages_total(key) : tenon_regions_total(key - 16));
}
__attribute__((export_name("tenon_tile_coverage"))) const char* port_tile_coverage(void) {
    static char text[TVT_PROBE_BYTES];
    return tvt_probe(view.atlas, text) ? text : NULL;
}
HOST(storage) extern double browser_storage(int key);
HOST(geometry) extern int browser_geometry(const PortPacket* packet);
HOST(next) extern int browser_next(int32_t* state);
HOST(present) extern void browser_present(uint32_t* image);
HOST(rays) extern void browser_rays(uint32_t* image, int w, int h, int samples);
bool port_blit(Surface src) {
    for (int i = 0; i < src.width * src.height; ++i) {
        uint32_t p = src.pixels[i];
        src.pixels[i] = (p & 0xff00ff00) | ((p & 255) << 16) | ((p >> 16) & 255);
    }
    browser_rays(src.pixels, src.width, src.height, tenon_port_option(RAY_WIDTH));
    memset(screen.pixels, 0, screen.width * screen.height * 4);
    screen.overlay = true;
    return true;
}
HOST(pcm) extern int browser_pcm(const float* ptr, int frames);
HOST(queued) extern int browser_queued(void);
HOST(drain) extern void browser_drain(void);

static int32_t options[OPTIONS] = {800, 450, 0, 0, 0, 0, -1, -1, 2, 0, 0};
static int32_t state[17] = {0, 0, -1, -1};
static uint32_t suspended[2 + 65536];

/** Reserve space once. Resetting the Asyncify stack between suspending and
 * resuming the Bid main loop would lose the address of its continuation. */
__attribute__((export_name("tenon_stack"))) uint32_t port_stack(void) {
    suspended[0] = (uint32_t)(suspended + 2);
    suspended[1] = (uint32_t)(suspended + 2 + 65536);
    return (uint32_t)suspended;
}
int32_t tenon_port_open(const char* title) {
    port_defaults(options);
    options[WIDTH] = port_default_width();
    if (!browser_open(title, options, OPTIONS))
        return 0;
    if (!port_surface(options[WIDTH], options[HEIGHT]))
        return 0;
    int gpu = browser_graphics();
    screen.hardware = gpu > 0;
    port_pressure = (TvPressure){0};
    if (screen.hardware)
        port_pressure.binding = (uint64_t)browser_storage(0);
    return gpu >= 0;
}
__attribute__((export_name("tenon_resize"))) int port_web_resize(int w, int h) {
    if (!port_resize(w, h))
        return 0;
    options[WIDTH] = w;
    options[HEIGHT] = h;
    return 1;
}
/** Called only between game ticks. A newly compiled pipeline can take
 * over from the CPU without pausing or replaying any game state. */
__attribute__((export_name("tenon_video"))) int port_video(int samples, int aa, int style,
                                                           int amount, int taps) {
    if (samples < 96 || samples > 3840 || (unsigned)aa > 4 || (unsigned)style > 7 ||
        (unsigned)amount > 100 || taps < 1 || taps > 16 || (taps & (taps - 1)))
        return 0;
    if (options[ANISOTROPY] != taps)
        tenon_rt_reset_history(1);
    options[ANISOTROPY] = taps;
    options[RAY_WIDTH] = samples;
    options[ANTIALIAS] = aa;
    options[FILTER] = style;
    options[FILTER_GAIN] = amount;
    screen.hardware = browser_graphics() > 0;
    if (!screen.hardware)
        port_pressure = (TvPressure){0};
    else
        port_pressure.binding = (uint64_t)browser_storage(0);
    return 1;
}
int32_t tenon_port_pad(int32_t kind, int32_t mask, const char* mark, const char* label) {
    return browser_pad(kind, mask, mark, label);
}
int32_t tenon_port_option(int32_t k) {
    return (unsigned)k < OPTIONS ? options[k] : 0;
}
int32_t tenon_port_input(int32_t k) {
    return (unsigned)k < sizeof(state) / sizeof(*state) ? state[k] : 0;
}
int32_t tenon_port_pump(void) {
    return browser_next(state);
}
/** Negative held keys mark a yield without consuming a playback tick. */
int32_t tenon_port_progress(int32_t done, int32_t total) {
    static int32_t progress[3] = {-1};
    progress[1] = done;
    progress[2] = total;
    return browser_next(progress);
}
int port_gpu_frame(const PortPacket* packet) {
    _Static_assert(
        offsetof(PortPacket, bytes) == 24 && offsetof(PortPacket, width) == 56 &&
            offsetof(PortPacket, pool) == 76 && offsetof(PortPacket, updates) == 108 &&
            offsetof(PortPacket, motion) == 124 && offsetof(PortPacket, feedback_id) == 152 &&
            offsetof(PortPacket, data) == 164 && sizeof(TexKeep) == 12 && sizeof(PageSpan) == 8,
        "WebGPU packet");
    int status = browser_geometry(packet);
    if (status > 0)
        tv_measure(&port_pressure, browser_storage(0), browser_storage(1), browser_storage(2),
                   (uint64_t)packet->pool.capacity * 96 * 48);
    else
        port_pressure = (TvPressure){0};
    return status;
}
int32_t tenon_port_show(void) {
    int n = screen.width * screen.height;
    for (int i = 0; i < n; ++i) {
        uint32_t p = screen.pixels[i];
        unsigned alpha = p >> 24;
        if (alpha == 0)
            continue;
        if (alpha == 255)
            screen.pixels[i] = (p & 0xff00ff00) | ((p & 255) << 16) | ((p >> 16) & 255);
        else {
            /** Canvas2D takes straight-alpha RGBA. UI stamps accumulate
             * premultiplied colors over the transparent GPU overlay. */
            int r = low(255, ((p >> 16) & 255) * 255 / alpha);
            int g = low(255, ((p >> 8) & 255) * 255 / alpha);
            int b = low(255, (p & 255) * 255 / alpha);
            screen.pixels[i] = (alpha << 24) | (b << 16) | (g << 8) | r;
        }
    }
    browser_present(screen.pixels);
    return 1;
}
int32_t tenon_port_close(void) {
    port_release();
    fflush(NULL);
    return 1;
}
bool port_sound_start(void) {
    return true;
}
int port_sound_queued(void) {
    return browser_queued();
}
bool port_sound_push(const float* stereo, int frames) {
    return browser_pcm(stereo, frames);
}
void port_sound_end(void) {
    browser_drain();
}

/** Bid 0.5 emits LLVMSizeOf (i64) for boxed values, including wasm32.
 * Keep the C runtime's size_t interface private and narrow only after
 * verifying the requested allocation is representable in linear memory. */
#undef bid_alloc
extern void* port_arena_alloc(size_t bytes);
extern _Noreturn void bid_exhausted(void);
void* bid_alloc(uint64_t size) {
    if (size > SIZE_MAX)
        bid_exhausted();
    return port_arena_alloc((size_t)size);
}
