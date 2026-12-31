#include "render/vulkan/display.h"
#include "export/inspector.h"
#include "screen.h"
#include <stdlib.h>
#include <string.h>

#define REQUIRE(x)                                                                                 \
    do {                                                                                           \
        if (!(x)) {                                                                                \
            fprintf(stderr, "%d: %s\n", __LINE__, #x);                                             \
            return false;                                                                          \
        }                                                                                          \
    } while (0)

static bool draw(int64_t id, int w, int h) {
    int64_t font = tenon_screen_font(TENON_TEST_FONT);
    REQUIRE(font && tenon_screen_shape(font, "W", 37) == 1 && tenon_screen_glyph(font, 0));
    int64_t sheet = tenon_screen_sheet(7, 3);
    REQUIRE(sheet);
    for (int i = 0; i < 21; i++)
        REQUIRE(tenon_screen_texel(sheet, i % 7, i / 7, (i * 1234591) & 0xffffff, i * 12));
    REQUIRE(tenon_screen_fill(id, -20, -3, 0, h, 255, 128));
    REQUIRE(tenon_screen_fill(id, 0, h + 1, w, h + 5, 255, 128));
    REQUIRE(tenon_screen_fill(id, 1, 0, w, h, 255, 64));
    REQUIRE(tenon_screen_fill(id, -4, -2, 174, h - 4, 0xff0088, 128));
    REQUIRE(tenon_screen_stamp(id, font, 146, 13, 149, 1, 220, 37, 0x0ba55d, 197));
    REQUIRE(tenon_screen_blit(id, sheet, 0, 0, 7, 3, 138, 23, w + 10, 86, 141, 27, w, h, 0x71adfa,
                              175, 7));
    REQUIRE(tenon_screen_stamp(id, font, -4, -7, 0, 0, 19, 18, 0xffaa00, 255));
    REQUIRE(tenon_screen_put(id, w * h - 1, 0x123456));
    tenon_screen_release(font);
    tenon_screen_dispose(sheet);
    return true;
}

/** Read the actual R8 NGX input, including the last pixel of every unaligned scan line. */
static bool coverage(Gpu* g, ToneMap* t, uint8_t* expected) {
    Surface plane = {0};
    unsigned w = t->layers.width, h = t->layers.height;
    REQUIRE(surface_create(&g->d, &plane, VK_FORMAT_R8_UNORM, 0, false, w, h));
    REQUIRE(surface_staging(&g->d, &plane, 1, VK_BUFFER_USAGE_TRANSFER_DST_BIT));
    REQUIRE(commands_begin(g) && hud_alpha(g, t, &plane));
    surface_blit_sampled(g, &plane);
    REQUIRE(surface_read(g, &plane));
    REQUIRE(!memcmp(plane.staging.mapped, expected, w * h));
    REQUIRE(expected[w * h - 1] == 255 && expected[40] == 160 && expected[w - 1] == 64);
    surface_free(&g->d, &plane);
    return true;
}

static bool compare(Gpu* g, ToneMap* t, const uint8_t* rgb) {
    Surface* result = hud_result(t);
    REQUIRE(result != &t->rgba);
    REQUIRE(surface_staging(&g->d, result, 4, VK_BUFFER_USAGE_TRANSFER_DST_BIT));
    REQUIRE(commands_begin(g) && surface_read(g, result));
    const uint8_t* rgba = result->staging.mapped;
    for (unsigned i = 0; i < t->layers.width * t->layers.height; ++i) {
        REQUIRE(!memcmp(rgba + 4 * i, rgb + 3 * i, 3));
        REQUIRE(rgba[4 * i + 3] == 255);
    }
    return true;
}

static bool submit(Gpu* g, ToneMap* t, bool alpha) {
    REQUIRE(hud_stage(g, t, alpha));
    REQUIRE(commands_begin(g));
    hud_encode(g, t);
    return commands_submit(g);
}

/** Exercise the public raster API on both paths with the same original tone-mapped bytes. */
bool check_hud(int64_t id) {
    Frame* f = rt_frame(id);
    Gpu* g = f->gpu;
    ToneMap* t = g->guides->display;
    HudQueue* q = &t->layers;
    unsigned w = f->resolved_width, h = f->resolved_height;
    size_t bytes = 3 * f->display_count;
    uint8_t *base = malloc(bytes), *cpu = malloc(bytes), *alpha = calloc(w * h, 1);
    REQUIRE(base && cpu && alpha && !q->recording);
    memcpy(base, f->display, bytes);
    REQUIRE(draw(id, w, h));
    memcpy(cpu, f->display, bytes);
    memcpy(f->display, base, bytes);
    REQUIRE(hud_reset(q, w, h) && draw(id, w, h));
    REQUIRE(!memcmp(base, f->display, bytes) && q->draws == 6);
    uint64_t before = g->profile.hud_bytes;
    REQUIRE(submit(g, t, false) && compare(g, t, cpu));
    uint64_t uploaded = g->profile.hud_bytes - before;
    REQUIRE(!g->profile.pool || uploaded < 4 * (size_t)w * h);
    REQUIRE(submit(g, t, true) && compare(g, t, cpu));
    REQUIRE(g->profile.hud_bytes == before + uploaded);
    unsigned count = g->profile.count[TIME_HUD];
    REQUIRE(submit(g, t, true) && count == g->profile.count[TIME_HUD]);
    hud_replay(q, base, alpha);
    REQUIRE(!memcmp(cpu, base, bytes) && coverage(g, t, alpha));
    int size = 0;
    uint8_t* png = inspector_png(f, &size);
    REQUIRE(png && size > 128 && !q->recording && !memcmp(f->display, cpu, bytes));
    free(png);

    /** An exhausted command budget must replay the earlier draw and accept the current one. */
    REQUIRE(hud_reset(q, w, h) && tenon_screen_fill(id, 0, 0, 3, 2, 0x8923de, 255));
    q->draws = 16384;
    REQUIRE(tenon_screen_put(id, 1, 123) && !q->recording);
    REQUIRE(tenon_screen_get(id, 0) == 0x8923de && tenon_screen_get(id, 1) == 123);
    free(alpha);
    free(cpu);
    free(base);
    return true;
}
