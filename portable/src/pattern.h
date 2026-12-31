#ifndef TENON_PORT_PATTERN_H
#define TENON_PORT_PATTERN_H
#include "draw.h"

/** Match shaders/surface.glsl and engine/render/cpu/surface.bid. The weather
 * RNG has a different sequence, so it cannot supply these material samples. */
static inline float grain_hash(uint32_t k) {
    k = k * 747796405u + 2891336453u;
    k = (k + (k >> 16)) * 1597334677u + 3812015801u;
    k = (k + (k >> 15)) * 668265263u + 374761393u;
    return (float)k * (1.f / 4294967296.f);
}
static inline float grain_smooth(float lo, float hi, float x) {
    float t = clampf((x - lo) / (hi - lo), 0, 1);
    return t * t * (3 - 2 * t);
}
static inline uint32_t grain_cell(float x) {
    /** Guard the signed float-to-int conversion on very large terrain. */
    return (uint32_t)(int32_t)clampf(x, -2147483648.f, 2147483520.f);
}
static float grain_noise(float x, float y) {
    float i = floorf(x), j = floorf(y);
    float u = grain_smooth(0, 1, x - i), v = grain_smooth(0, 1, y - j);
    uint32_t k = grain_cell(i) + grain_cell(j) * 4099u;
    float a = grain_hash(k) * (1 - u) + grain_hash(k + 1) * u;
    float b = grain_hash(k + 4099) * (1 - u) + grain_hash(k + 4100) * u;
    return a * (1 - v) + b * v;
}

static float grain_strength(int kind, float s, V3 p, V3 n, V3 coord) {
    if (kind == 2) {
        V3 q = scale(coord, s);
        float y = q.y + .26f, z = q.z - .17f, r = sqrtf(y * y + z * z);
        float grain = grain_noise(q.x * .7f, r * 10);
        float fine = grain_noise(q.x * 3, r * 67);
        float ring = sinf(r * 99 + grain * 7 + sinf(q.x * 2));
        return .08f + .43f * grain + .23f * fine + .21f * ring;
    }
    if (kind >= 4) {
        float a = (p.x + p.z * .43f) * s;
        float b = (p.y + p.x * .074f - p.z * .21f) * s;
        float base = grain_noise(a * 1.64f, b * 1.13f);
        float detail = grain_noise(a * 6.1f + base, b * 9.44f);
        float grain = grain_noise(29 * a + detail, 36 * b);
        float grit = grain_noise(129 * a, 132 * b);
        if (kind == 5)
            return grain_smooth(.22f, .88f,
                                base * .34f + detail * .33f + grain * .19f + grit * .25f);
        float h = 1.97f * b + .64f * base + .18f * detail + .06f * grain;
        h -= floorf(h);
        float line = 1 - grain_smooth(0, .11f, fminf(h, 1 - h));
        float wash = grain_noise(4.8f * a, .73f * b + .2f * detail);
        return clampf(.34f * base + .24f * detail + .24f * grain + .18f * grit + .25f * wash -
                          .15f + .36f * line * grain_smooth(.1f, .74f, detail),
                      0, 1);
    }
    float x = fabsf(n.x), y = fabsf(n.y), z = fabsf(n.z);
    bool top = y > fmaxf(x, z);
    float u = (top || x <= z ? p.x : p.z) * s, v = (top ? p.z : p.y) * s;
    if (kind == 1) {
        float i = floorf(u), j = floorf(v);
        float dx = u - i, dy = v - j;
        float seam = fminf(fminf(dx, 1 - dx), fminf(dy, 1 - dy));
        return 1 - grain_smooth(.002f, .009f, seam) + .1f * grain_noise(i * 1.3f, j * 1.3f);
    }
    return .6f * grain_noise(u * 8, v * 8) + .4f * grain_noise(u * 110, v * 110);
}
#endif
