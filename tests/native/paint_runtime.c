#include "assets/paint_runtime.h"
#include <math.h>
#include <stdio.h>

#define CHECK(value)                                                                               \
    do {                                                                                           \
        if (!(value)) {                                                                            \
            fprintf(stderr, "line %d: %s\n", __LINE__, #value);                                    \
            return 1;                                                                              \
        }                                                                                          \
    } while (0)

/** Each fresh bake reads a nonuniform source and produces all five maps. The editable instance
 * must match it exactly, including alpha, packed channels, lower mip levels and tangent normals.
 */
static int material(Atlas* a, int m, double tint, double gain) {
    int64_t id = a->id;
    char pixels[64 * 6 + 1];
    for (int i = 0; i < 64; ++i)
        memcpy(pixels + i * 6, i % 3 ? "CC4413" : "0877DD", 6);
    pixels[64 * 6] = 0;
    CHECK(tenon_texture_grid(id, m, 8, pixels));
    atlas_filter(a);
    CHECK(tenon_texture_node(id, 1, "uv", 0, 0, 0, 0, 0, 0));
    CHECK(!tenon_texture_label(id, 1, "NotAnInput"));
    CHECK(tenon_texture_node(id, 2, "albedo", 1, 0, 0, 0, 0, 0));
    CHECK(tenon_texture_node(id, 3, "color", 0, 0, 0, tint, .7, .9));
    CHECK(tenon_texture_label(id, 3, "Tint"));
    CHECK(tenon_texture_node(id, 4, "multiply", 2, 3, 0, 0, 0, 0));
    CHECK(tenon_texture_node(id, 5, "value", 0, 0, 0, gain, 0, 0));
    CHECK(!tenon_texture_label(id, 5, "Tint"));
    CHECK(tenon_texture_label(id, 5, "Gain"));
    CHECK(tenon_texture_node(id, 6, "checker", 1, 0, 0, 3, 0, 0));
    CHECK(tenon_texture_node(id, 7, "multiply", 5, 6, 0, 0, 0, 0));
    CHECK(tenon_texture_node(id, 8, "value", 0, 0, 0, 1, 0, 0));
    CHECK(tenon_texture_label(id, 8, "Unused"));
    CHECK(tenon_texture_bake(id, m, 32, 4, 6, 5, 3, 7, 6, 0));
    CHECK(!tenon_texture_stage(id, m, "Gain", 1, .1, 0, 0));
    atlas_filter(a);
    return 0;
}

static bool matches(const Atlas* a, unsigned reference) {
    for (unsigned i = 0; i < MAP_COUNT; ++i) {
        uint32_t offset = a->maps[0][i].offset;
        const uint32_t* expected = a->pixels + a->maps[reference][i].offset;
        size_t bytes = mip_size(32, 32) * 4;
        if (memcmp(a->pixels + offset, expected, bytes) ||
            memcmp(atlas_pixels(a) + offset, expected, bytes))
            return false;
    }
    return true;
}

static void patch(void* ctx, uint32_t src, uint32_t dst, uint32_t bytes) {
    (void)ctx;
    (void)src;
    (void)dst;
    (void)bytes;
}

static int exercise(Atlas* a) {
    int64_t id = a->id;
    uint32_t bytes = atlas_size(a) * 4u;
    uint32_t previous = a->revision;
    CHECK(matches(a, 1));
    CHECK(tenon_texture_stage(id, 0, "Gain", 1, .6, 0, 0));
    CHECK(!tenon_texture_stage(id, 0, "Tint", 1, .4, 0, 0));
    CHECK(!tenon_texture_stage(id, 0, "Unused", 1, .4, 0, 0));
    CHECK(!tenon_texture_stage(id, 0, "Gain", 1, NAN, 0, 0));
    CHECK(!tenon_texture_stage(id, 0, "Gain", 1, 1025, 0, 0));
    CHECK(tenon_texture_apply(id, 0, 1) == 2 && matches(a, 1));
    CHECK(tenon_texture_stage(id, 0, "Tint", 3, .125, .7, .9));
    CHECK(tenon_texture_apply(id, 0, 0) == 2 && matches(a, 1));
    CHECK(tenon_texture_apply(id, 0, 1) == 2 && a->revision == previous);
    CHECK(tenon_texture_stage(id, 0, "Tint", 3, .125, .7, .9));
    CHECK(tenon_texture_apply(id, 0, 1) == 1 && matches(a, 2));
    TexDelta delta = atlas_delta(a);
    CHECK(tex_matches(delta, previous, bytes));
    CHECK(tex_apply(delta, bytes, false, patch, NULL).written == mip_size(32, 32) * 8);
    previous = a->revision;
    CHECK(tenon_texture_stage(id, 0, "Tint", 3, .125, .7, .9));
    CHECK(tenon_texture_apply(id, 0, 1) == 2 && a->revision == previous);
    CHECK(tenon_texture_stage(id, 0, "Gain", 1, .8, 0, 0));
    CHECK(tenon_texture_apply(id, 0, 1) == 1 && matches(a, 3));
    CHECK(tex_apply(atlas_delta(a), bytes, false, patch, NULL).written == mip_size(32, 32) * 8);
    CHECK(tenon_texture_stage(id, 0, "Gain", 0, 0, 0, 0));
    CHECK(tenon_texture_apply(id, 0, 1) == 1 && matches(a, 2));
    CHECK(tenon_texture_stage(id, 0, "Tint", 3, 0, 0, 0));
    CHECK(tenon_texture_stage(id, 0, "", 0, 0, 0, 0));
    CHECK(tenon_texture_apply(id, 0, 1) == 1 && matches(a, 1));
    CHECK(tenon_texture_stage(id, 0, "Gain", 1, .8, 0, 0));
    CHECK(tenon_texture_stage(id, 0, "Tint", 3, .125, .7, .9));
    CHECK(tenon_texture_apply(id, 0, 1) == 1 && matches(a, 3));
    CHECK(tenon_texture_stage(id, 0, "", 0, 0, 0, 0));
    CHECK(tenon_texture_apply(id, 0, 1) == 1 && matches(a, 1));
    CHECK(atlas_size(a) * 4u == bytes);
    return 0;
}

int main(void) {
    int64_t id = tenon_texture_create();
    Atlas* a = get_atlas(id);
    CHECK(a && !tenon_texture_stage(id, 1, "Missing", 1, 1, 0, 0));
    CHECK(!material(a, 0, .9, .3));
    CHECK(!material(a, 1, .9, .3));
    CHECK(!material(a, 2, .125, .3));
    CHECK(!material(a, 3, .125, .8));
    CHECK(atlas_reserve(a, 256 * 1024));
    CHECK(!exercise(a));
    a->pool = calloc(1, sizeof(TexPool));
    CHECK(a->pool);
    a->pool->count = a->count + 1;
    a->pool->original = a->count;
    a->pool->joined = malloc(a->pool->count * 4u);
    CHECK(a->pool->joined);
    memcpy(a->pool->joined, a->pixels, a->count * 4u);
    a->pool->joined[a->count] = 0x12345678u;
    CHECK(!exercise(a));
    CHECK(a->pool->joined[a->count] == 0x12345678u);
    tenon_texture_release(id);
    CHECK(!tenon_texture_apply(id, 0, 1));
    return 0;
}
