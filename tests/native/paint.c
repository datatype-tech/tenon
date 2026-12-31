#include "assets/atlas.h"
#include <math.h>
#include <stdio.h>
#include <string.h>

#define CHECK(expr)                                                                                \
    do {                                                                                           \
        if (!(expr)) {                                                                             \
            fprintf(stderr, "%d: %s\n", __LINE__, #expr);                                          \
            return 1;                                                                              \
        }                                                                                          \
    } while (0)

/** The full engine normally fills lower levels from Bid. This test inspects only level zero. */
static int finish(int64_t id) {
    CHECK(tenon_texture_filter(id));
    while (tenon_texture_pending(id, 0) > 0) {
        uint32_t w = tenon_texture_pending(id, 0), h = tenon_texture_pending(id, 1);
        for (size_t i = w * h; i < mip_size(w, h); ++i)
            CHECK(tenon_texture_write(id, (int)i, 0));
        CHECK(tenon_texture_commit(id));
    }
    return 0;
}

static uint32_t pixel(const Atlas* atlas, int m, int slot, int x, int y) {
    Texture t = atlas->maps[m][slot];
    return atlas->pixels[t.offset + y * t.width + x];
}

static int colors(void) {
    int64_t id = tenon_texture_create();
    const Atlas* atlas = get_atlas(id);
    CHECK(atlas);
    CHECK(!tenon_texture_node(id, 0, "uv", 0, 0, 0, 0, 0, 0));
    CHECK(!tenon_texture_node(id, 1, "uv", 1, 0, 0, 0, 0, 0));
    CHECK(!tenon_texture_node(id, 1, "unknown", 0, 0, 0, 0, 0, 0));
    CHECK(!tenon_texture_node(id, 1, "color", 0, 0, 0, NAN, 0, 0));
    CHECK(tenon_texture_node(id, 1, "uv", 0, 0, 0, 0, 0, 0));
    CHECK(!tenon_texture_node(id, 2, "noise", 1, 0, 0, 0, 0, 0));
    CHECK(tenon_texture_node(id, 2, "checker", 1, 0, 0, 2, 0, 0));
    CHECK(tenon_texture_node(id, 3, "color", 0, 0, 0, 1, 0.5, 0));
    CHECK(tenon_texture_node(id, 4, "color", 0, 0, 0, 0, 0.25, 1));
    CHECK(tenon_texture_node(id, 5, "mix", 3, 4, 2, 0, 0, 0));
    CHECK(tenon_texture_node(id, 6, "value", 0, 0, 0, 0.25, 0, 0));
    CHECK(!tenon_texture_bake(id, 0, 33, 5, 2, 6, 3, 2, 6, 2));
    CHECK(!tenon_texture_bake(id, 0, 32, 9, 2, 6, 3, 2, 6, 2));
    CHECK(!tenon_texture_bake(id, 0, 32, 0, 0, 0, 0, 0, 0, 0));
    CHECK(!atlas->pending && !atlas->count);
    CHECK(tenon_texture_bake(id, 0, 32, 5, 2, 6, 3, 2, 6, 2));
    CHECK(atlas->pending == 5 && atlas->count == mip_size(32, 32) * 5);
    CHECK(!tenon_texture_bake(id, 1, 32, 5, 0, 0, 0, 0, 0, 0));
    CHECK(pixel(atlas, 0, 0, 4, 4) == 0x0000bcffu);
    CHECK(pixel(atlas, 0, 0, 19, 3) == 0xffff8900u);
    CHECK(pixel(atlas, 0, 1, 4, 4) == 0xff0040ffu);
    CHECK(pixel(atlas, 0, 1, 4, 18) == 0xffff40ffu);
    CHECK(pixel(atlas, 0, 2, 18, 4) == 0xff00bcffu);
    CHECK(pixel(atlas, 0, 4, 4, 4) == 0xff404040u);
    CHECK(pixel(atlas, 0, 3, 4, 4) == 0xffff8080u);
    CHECK((pixel(atlas, 0, 3, 15, 4) & 255) < 128);
    CHECK((pixel(atlas, 0, 3, 0, 4) & 255) > 128);
    CHECK(!finish(id));
    CHECK(!atlas->pending);
    uint32_t original[32 * 32];
    memcpy(original, atlas->pixels, sizeof(original));
    CHECK(tenon_texture_node(id, 1, "uv", 0, 0, 0, 0, 0, 0));
    CHECK(tenon_texture_node(id, 2, "albedo", 1, 0, 0, 0, 0, 0));
    CHECK(tenon_texture_node(id, 3, "mask", 1, 0, 0, 0, 0, 0));
    CHECK(!tenon_texture_bake(id, 1, 32, 2, 0, 0, 0, 0, 0, 3));
    CHECK(tenon_texture_bake(id, 0, 32, 2, 0, 0, 0, 0, 0, 3));
    CHECK(!memcmp(original, atlas->pixels + atlas->maps[0][0].offset, sizeof(original)));
    tenon_texture_release(id);
    CHECK(!get_atlas(id));
    return 0;
}

static int repeat(void) {
    for (PaintOp op = P_NOISE; op <= P_RADIAL; ++op) {
        for (int i = 0; i < 16; ++i) {
            PaintValue a = {i / 16.0f, 0.625f, 0}, b = {a.r - 1, a.g + 1, 0};
            float x = paint_pattern(op, a, 7).r, y = paint_pattern(op, b, 7).r;
            CHECK(x >= 0 && x <= 1 && fabsf(x - y) < 1e-6f);
        }
    }
    return 0;
}

static int grid(void) {
    int64_t id = tenon_texture_create();
    Atlas* a = get_atlas(id);
    char data[8 * 8 * 6 + 1] = {0};
    CHECK(a && !tenon_texture_grid(id, 0, 8, data));
    for (int i = 0; i < 64; i++)
        memcpy(data + i * 6, "00a2Ff", 6);
    CHECK(!tenon_texture_grid(id, -1, 8, data));
    CHECK(!tenon_texture_grid(id, 0, 9, data));
    data[383] = 'g';
    CHECK(!tenon_texture_grid(id, 0, 8, data) && !a->count && !a->pending);
    data[383] = '0';
    CHECK(tenon_texture_grid(id, 0, 8, data));
    CHECK(a->pixels[0] == 0xffffa200 && a->pixels[63] == 0xfff0a200);
    CHECK(a->maps[0][0].flags == 5 && !tenon_texture_grid(id, 1, 8, data));
    CHECK(!finish(id) && !tenon_texture_grid(id, 0, 8, data));
    CHECK(tenon_texture_grid(id, 1, 8, data) && !finish(id));
    tenon_texture_release(id);
    return 0;
}

/** Verify that invalid texels never publish one half of a layered terrain surface. */
static int terrain_layers(void) {
    const int64_t id = tenon_texture_create();
    Atlas* a = get_atlas(id);
    char data[8 * 8 * 10 + 1] = {0};
    for (int i = 0; i < 64; i++)
        memcpy(data + i * 10, i % 2 ? "2050A000FF" : "2050A0FF00", 10);
    CHECK(a && !tenon_texture_grid(id, 0, 8, data));
    data[639] = 'z';
    CHECK(!tenon_texture_layers(id, 0, 8, data) && !a->count && !a->pending);
    CHECK(!a->maps[0][0].width && !a->maps[0][1].width);
    data[639] = 'F';
    CHECK(tenon_texture_layers(id, 0, 8, data) && a->pending == 2);
    CHECK(a->queue[0].srgb && !a->queue[1].srgb);
    const uint32_t start = a->queue[1].offset;
    CHECK(a->pixels[0] == 0xffa05020 && a->pixels[start] == 0xff00ffff);
    CHECK(a->pixels[start + 63] == 0xffff00ff && a->maps[0][1].flags == 5);
    CHECK(tenon_texture_pending(id, 2) == 0 && tenon_texture_read(id, 0) == 0xff00ffff);
    CHECK(!finish(id) && !tenon_texture_layers(id, 0, 8, data));
    CHECK(a->maps[0][1].offset == start && a->maps[0][1].height == 8);
    tenon_texture_release(id);
    return 0;
}

int main(void) {
    return colors() || repeat() || grid() || terrain_layers();
}
