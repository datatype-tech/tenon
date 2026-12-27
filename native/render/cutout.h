#ifndef TENON_RENDER_CUTOUT_H
#define TENON_RENDER_CUTOUT_H
#include "scene.h"
#include <math.h>

static inline Vec4 map_barycentric(const Vertex* p, float b, float c) {
    const float a = 1 - b - c;
    const Vec4 x = p[0].coordinate, y = p[1].coordinate, z = p[2].coordinate;
    Vec4 uv = {x.x * a + y.x * b + z.x * c, x.y * a + y.y * b + z.y * c,
               x.z * a + y.z * b + z.z * c, x.w * a + y.w * b + z.w * c};
    return uv;
}

// UV order follows KHR_texture_transform (scale, rotation, offset).
static inline void map_coord(const Texture* tex, const Mapping* op, Vec4 uv, float* x, float* y) {
    float u = (tex->flags & MAP_UV1) ? uv.z : uv.x;
    float v = (tex->flags & MAP_UV1) ? uv.w : uv.y;
    if ((tex->flags & MAP_TRANSFORM) != 0) {
        const Vec4 t = op->uv, r = op->rotation_mask;
        u *= t.z;
        v *= t.w;
        *x = t.x + (r.x * u - r.y * v);
        *y = t.y + (r.y * u + r.x * v);
    } else {
        *x = u;
        *y = v;
    }
}
static inline float map_repeat(float x, unsigned mode) {
    switch (mode & 3u) {
    case 1:
        return fminf(1, fmaxf(x, 0));
    case 2:
        return 1 - fabsf(2 * (x * .5f - floorf(x * .5f)) - 1);
    default:
        return x - floorf(x);
    }
}
static inline int map_edge(int k, int size, unsigned mode) {
    if (k < 0)
        return (mode & 3u) ? 0 : size - 1;
    if (k >= size)
        return (mode & 3u) ? size - 1 : 0;
    return k;
}
static inline uint32_t map_pixel(const uint32_t* pixels, const Texture* t, int x, int y) {
    return pixels[t->offset + map_edge(x, t->width, t->flags) +
                  t->width * map_edge(y, t->height, t->flags >> 2)];
}
static inline float map_alpha(const uint32_t* pixels, const Texture* t, int x, int y) {
    return (map_pixel(pixels, t, x, y) >> 24) * (1.0f / 255);
}
static inline float coverage(const uint32_t* pixels, const Texture* t, const Mapping* op, Vec4 uv) {
    if (!t->width)
        return 1;
    float x, y;
    map_coord(t, op, uv, &x, &y);
    x = map_repeat(x, t->flags) * t->width;
    y = map_repeat(y, t->flags >> 2) * t->height;
    if (t->flags & 16)
        return map_alpha(pixels, t, (int)x, (int)y);
    int i = (int)floorf(x - .5f), j = (int)floorf(y - .5f);
    x -= i + .5f;
    y -= j + .5f;
    float a = map_alpha(pixels, t, i, j) * (1 - x) + map_alpha(pixels, t, i + 1, j) * x;
    float b = map_alpha(pixels, t, i, j + 1) * (1 - x) + map_alpha(pixels, t, i + 1, j + 1) * x;
    return a * (1 - y) + b * y;
}
static inline float opacity(const uint32_t* pixels, const Texture* t, const Mapping* op, Vec4 uv) {
    if (!(t->flags & MAP_BLEND))
        return 1;
    return fminf(1, op->rotation_mask.w * coverage(pixels, t, op, uv));
}
static inline bool covered(const uint32_t* pixels, const Texture* t, const Mapping* op, Vec4 uv) {
    if (!(t->flags & MAP_ALPHA))
        return true;
    float alpha = op->rotation_mask.w * coverage(pixels, t, op, uv);
    return (t->flags & MAP_BLEND) ? alpha > 0 : alpha >= op->rotation_mask.z;
}
#endif
