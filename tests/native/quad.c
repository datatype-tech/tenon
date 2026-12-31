/** Check packed sampling against independent texel reads, with no SIMD assumptions. */
#include "render/rgbe.h"
#include "render/sampler.h"
#include <stdio.h>

static uint32_t atlas[20000];

static int pixel(Texture t, float u, float v) {
    float x = map_repeat(u, t.flags), y = map_repeat(v, t.flags >> 2);
    Texture resident = map_resident(atlas, t, x, y);
    x *= resident.width;
    y *= resident.height;
    int i = (int)floorf(x - .5f), j = (int)floorf(y - .5f);
    x -= i + .5f;
    y -= j + .5f;
    int nearest = t.flags & 16u;
    uint32_t colors[4];
    map_quad(atlas, &resident, i, j, colors);
    for (unsigned k = 0; k < 4; ++k) {
        uint32_t p = map_pixel(atlas, &resident, i + (int)(k & 1), j + (int)(k >> 1));
        if (p != colors[k])
            return 1;
    }
    Mapping op = {0};
    Vec4 uv = {u, v, 0, 0};
    for (int srgb = 0; srgb <= 1; ++srgb) {
        Vec4 actual = map_level(atlas, &t, u, v, srgb);
        Vec4 a = map_lerp(map_decode(colors[0], srgb), map_decode(colors[1], srgb), x);
        Vec4 b = map_lerp(map_decode(colors[2], srgb), map_decode(colors[3], srgb), x);
        Vec4 expected = nearest ? map_decode(colors[(x >= .5f) + 2 * (y >= .5f)], srgb)
                                : map_lerp(a, b, y);
        if (fabsf(actual.x - expected.x) > 1e-6f || fabsf(actual.y - expected.y) > 1e-6f ||
            fabsf(actual.z - expected.z) > 1e-6f || fabsf(actual.w - expected.w) > 1e-6f ||
            fabsf(coverage(atlas, &t, &op, uv) - actual.w) > 1e-6f)
            return 2;
    }
    return 0;
}

int main(void) {
    for (unsigned i = 0; i < 20000; ++i)
        atlas[i] = 2654435761u * i;
    for (unsigned e = 0; e < 256; ++e) {
        uint32_t p = (e << 24) | (e << 16) | ((255 - e) << 8) | ((e + 3) & 255);
        Vec4 d = map_decode(p, false);
        float k = 1.f / 255;
        if (d.x != ((e + 3) & 255) * k || d.y != (255 - e) * k || d.z != e * k || d.w != e * k ||
            rgbe_scale(p) != ldexpf(1, (int)e - 136))
            return 1;
    }

    /** 95 x 73, with three fine tiles and the upper-right tile sampling
     * a common 48 x 37 mip. Include repeats, seams and the final half texel. */
    atlas[0] = 4096;
    atlas[1] = 0x10000004;
    atlas[2] = 8192;
    atlas[3] = 9216;
    Texture maps[] = {{10000, 1, 1, 0}, {10001, 1, 17, 0}, {10018, 95, 73, 0},
                      {10018, 64, 64, MAP_TILED}, {0, 95, 73, MAP_TILED}};
    const float points[] = {-2, -.01f, 0, .00001f, .17f, .5f, 63.9f / 95, 64.1f / 95,
                            64.f / 73, .98f, .9999f, 1, 1.25f, 2};
    for (unsigned m = 0; m < sizeof(maps) / sizeof(*maps); ++m) {
        for (unsigned mask = 0; mask < 32; ++mask) {
            Texture t = maps[m];
            t.flags |= mask;
            for (unsigned x = 0; x < sizeof(points) / sizeof(*points); ++x) {
                for (unsigned y = 0; y < sizeof(points) / sizeof(*points); ++y) {
                    int error = pixel(t, points[x], points[y]);
                    if (error) {
                        fprintf(stderr, "map %u flags %u uv %u,%u mismatch %d\n", m, mask, x, y, error);
                        return 1;
                    }
                }
            }
        }
    }
    return 0;
}
