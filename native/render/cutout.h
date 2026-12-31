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

/** UV order follows KHR_texture_transform (scale, rotation, offset). */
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
static inline bool map_tiled(const Texture* t) {
    return (t->flags & MAP_TILED) && (t->width > 64 || t->height > 64);
}
/** Enabled levels start with the immutable base of a logical page range. */
static inline uint32_t map_header(const Texture* t) {
    return (t->flags & MAP_FEEDBACK) != 0;
}
static inline void map_coarser(Texture* t) {
    t->offset +=
        map_tiled(t) ? map_header(t) + ((t->width + 63) / 64) * ((t->height + 63) / 64)
                     : t->width * t->height;
    t->width = (t->width + 1) / 2;
    t->height = (t->height + 1) / 2;
}

/** Filter in the resident mip's coordinate system. Dividing each original
 * tap independently would turn missing high-resolution tiles into point samples. */
static inline Texture map_observe(const uint32_t* pixels, Texture t, float u, float v,
                                  PageFeedback* feedback) {
    if (map_tiled(&t)) {
        uint32_t x = map_edge((int)(u * t.width), t.width, t.flags);
        uint32_t y = map_edge((int)(v * t.height), t.height, t.flags >> 2);
        uint32_t k = x / 64 + ((t.width + 63) / 64) * (y / 64);
        if (map_header(&t) && feedback)
            page_sample(feedback, pixels[t.offset] + k);
        uint32_t page = pixels[t.offset + map_header(&t) + k];
        for (uint32_t i = 0; i < (page >> 28); ++i)
            map_coarser(&t);
    }
    return t;
}

static inline Texture map_resident(const uint32_t* pixels, Texture t, float u, float v) {
    return map_observe(pixels, t, u, v, NULL);
}

static inline uint32_t map_pixel(const uint32_t* pixels, const Texture* t, int x, int y) {
    uint32_t u = map_edge(x, t->width, t->flags);
    uint32_t v = map_edge(y, t->height, t->flags >> 2);
    if (!map_tiled(t))
        return pixels[t->offset + u + t->width * v];
    uint32_t page = pixels[t->offset + map_header(t) + u / 64 + ((t->width + 63) / 64) * (v / 64)];
    uint32_t scale = 1u << (page >> 28);
    u /= scale;
    v /= scale;
    unsigned remaining = (t->width + scale - 1) / scale - (u / 64) * 64;
    unsigned stride = remaining < 64 ? remaining : 64;
    return pixels[(page & 0x0fffffffu) + u % 64 + stride * (v % 64)];
}
/** Address four neighbours as a group. Resident tiles may straddle pages
 * (and even different fallback mip levels), so preserve independent taps. */
static inline void map_quad(const uint32_t* pixels, const Texture* t, int x, int y,
                            uint32_t rgba[4]) {
    if (map_tiled(t)) {
        rgba[0] = map_pixel(pixels, t, x, y);
        rgba[1] = map_pixel(pixels, t, x + 1, y);
        rgba[2] = map_pixel(pixels, t, x, y + 1);
        rgba[3] = map_pixel(pixels, t, x + 1, y + 1);
        return;
    }
    unsigned left = map_edge(x, t->width, t->flags);
    unsigned right = map_edge(x + 1, t->width, t->flags);
    unsigned top = t->offset + t->width * map_edge(y, t->height, t->flags >> 2);
    unsigned bottom = t->offset + t->width * map_edge(y + 1, t->height, t->flags >> 2);
    rgba[0] = pixels[top + left];
    rgba[1] = pixels[top + right];
    rgba[2] = pixels[bottom + left];
    rgba[3] = pixels[bottom + right];
}

static inline float map_alpha(const uint32_t* pixels, const Texture* t, int x, int y) {
    return (map_pixel(pixels, t, x, y) >> 24) * (1.0f / 255);
}
static inline float coverage(const uint32_t* pixels, const Texture* t, const Mapping* op, Vec4 uv) {
    if (!t->width)
        return 1;
    float x, y;
    map_coord(t, op, uv, &x, &y);
    x = map_repeat(x, t->flags);
    y = map_repeat(y, t->flags >> 2);
    Texture level = map_resident(pixels, *t, x, y);
    t = &level;
    x *= t->width;
    y *= t->height;
    if (t->flags & 16)
        return map_alpha(pixels, t, (int)x, (int)y);
    /** Wrapped coordinates are non-negative. Only the first half texel floors to -1. */
    int i = (int)(x - .5f) - (x < .5f), j = (int)(y - .5f) - (y < .5f);
    x -= i + .5f;
    y -= j + .5f;
    uint32_t rgba[4];
    map_quad(pixels, t, i, j, rgba);
    const float unit = 1.0f / 255;
    float a = ((rgba[0] >> 24) * unit) * (1 - x) + ((rgba[1] >> 24) * unit) * x;
    float b = ((rgba[2] >> 24) * unit) * (1 - x) + ((rgba[3] >> 24) * unit) * x;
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
