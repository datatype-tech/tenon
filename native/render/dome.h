#ifndef TENON_DOME_H
#define TENON_DOME_H
#include "scene.h"
#include "rgbe.h"
#include <math.h>

static inline Vec4 dome_local(const Dome* d, Vec4 v) {
    Vec4 q = d->control;
    Vec4 r = {q.x * v.x + q.y * v.z, v.y, q.x * v.z - q.y * v.x, 0};
    return r;
}

/** Forward (-Z) faces the centre, north (+Y) is the first scanline. */
static inline Vec4 dome_uv(const Dome* d, Vec4 direction) {
    Vec4 p = dome_local(d, direction);
    /** Keep the angles and wrap in double. A float libm difference near a
     * bright texel survives temporal accumulation and the lens gather. */
    double u = p.x == 0 && p.z == 0 ? 0.5 : atan2(p.x, -p.z) * 0.15915494309189534 + 0.5;
    double v = acos(fminf(1, fmaxf(-1, p.y))) * 0.3183098861837907;
    Vec4 r = {(float)(u - floor(u)), (float)v, 0, 0};
    return r;
}

static inline Vec4 dome_pixel(const uint32_t* map, Texture t, int x, int y) {
    if (x < 0)
        x = (int)t.width - 1;
    if (x >= (int)t.width)
        x = 0;
    if (y < 0)
        y = 0;
    if (y >= (int)t.height)
        y = t.height - 1;
    uint32_t p = map[t.offset + y * t.width + x];
    if (!p) {
        Vec4 zero = {0, 0, 0, 0};
        return zero;
    }
    float f = rgbe_scale(p);
    Vec4 r = {f * ((p & 255) + 0.5f), f * (((p >> 8) & 255) + 0.5f), f * (((p >> 16) & 255) + 0.5f),
              0};
    return r;
}

static inline Vec4 dome_mix(Vec4 a, Vec4 b, float t) {
    Vec4 r = {a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t, 0};
    return r;
}

static inline Vec4 dome_level(const uint32_t* map, Texture t, Vec4 uv) {
    float x = uv.x * t.width - 0.5f, y = uv.y * t.height - 0.5f;
    int i = (int)floorf(x), j = (int)floorf(y);
    Vec4 a = dome_mix(dome_pixel(map, t, i, j), dome_pixel(map, t, i + 1, j), x - i);
    Vec4 b = dome_mix(dome_pixel(map, t, i, j + 1), dome_pixel(map, t, i + 1, j + 1), x - i);
    return dome_mix(a, b, y - j);
}

static inline Texture dome_next(Texture t) {
    t.offset += t.width * t.height;
    t.width = (t.width + 1) / 2;
    t.height = (t.height + 1) / 2;
    return t;
}

static inline Vec4 dome_radiance(const Dome* d, const uint32_t* map, Vec4 dir, float rough) {
    Texture t = d->image;
    Vec4 uv = dome_uv(d, dir);
    float level = rough > 0 ? log2f(1 + 0.22f * t.width * rough * rough) : 0;
    int k = (int)level;
    for (int i = 0; i < k; i++)
        t = dome_next(t);
    Vec4 r = dome_level(map, t, uv);
    if (level > k && k < d->control.w)
        r = dome_mix(r, dome_level(map, dome_next(t), uv), level - k);
    r.x *= d->control.z;
    r.y *= d->control.z;
    r.z *= d->control.z;
    return r;
}

static inline Vec4 dome_diffuse(const Dome* d, Vec4 normal) {
    Vec4 n = dome_local(d, normal);
    float x = n.x, y = n.y, z = n.z;
    float basis[] = {1, x, y, z, x * y, y * z, 3 * y * y - 1, x * z, x * x - z * z};
    Vec4 v = {0, 0, 0, 0};
    for (int k = 0; k < 9; ++k) {
        v.x += d->diffuse[k].x * basis[k];
        v.y += d->diffuse[k].y * basis[k];
        v.z += d->diffuse[k].z * basis[k];
    }
    v.x = fmaxf(v.x, 0) * d->control.z;
    v.y = fmaxf(v.y, 0) * d->control.z;
    v.z = fmaxf(v.z, 0) * d->control.z;
    return v;
}
#endif
