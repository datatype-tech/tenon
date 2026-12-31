#ifndef TENON_MAP_FOOTPRINT_H
#define TENON_MAP_FOOTPRINT_H
#include "scene.h"
#include <math.h>

/** Inverse Gram matrix of the two triangle edges projected perpendicular
 * to the ray, scaled by the squared width of a pixel at the hit point.
 * Store both UV sets in edge form. Each material slot may transform them. */
typedef struct {
    Vec4 du, dv;
    float aa, ab, bb;
    int limit;
} MapCone;

typedef struct {
    float x, y;
} MapAxis;

static inline MapAxis map_delta(Vec4 p, const Texture* t, const Mapping* op) {
    float x = t->flags & MAP_UV1 ? p.z : p.x;
    float y = t->flags & MAP_UV1 ? p.w : p.y;
    if (t->flags & MAP_TRANSFORM) {
        float u = x * op->uv.z, v = y * op->uv.w;
        x = u * op->rotation_mask.x - v * op->rotation_mask.y;
        y = u * op->rotation_mask.y + v * op->rotation_mask.x;
    }
    MapAxis q = {x * t->width, y * t->height};
    return q;
}

/** Select the major eigenvector of the projected footprint in texels.
 * Widen the mip if the requested tap budget cannot cover the long axis. */
static inline int map_kernel(const MapCone* c, const Texture* t, const Mapping* op, float* span,
                             float* step_x, float* step_y) {
    const MapAxis a = map_delta(c->du, t, op), b = map_delta(c->dv, t, op);
    const float x = c->aa * a.x * a.x + 2 * c->ab * a.x * b.x + c->bb * b.x * b.x;
    const float y = c->aa * a.y * a.y + 2 * c->ab * a.y * b.y + c->bb * b.y * b.y;
    const float xy = c->aa * a.x * a.y + c->ab * (a.x * b.y + a.y * b.x) + c->bb * b.x * b.y;
    const float d = x - y;
    const float major2 = .5f * (x + y + sqrtf(d * d + 4 * xy * xy));
    const float area = (*span) * (*span);
    if (!isfinite(major2) || !(major2 > 1.5625f && major2 > 1.25f * area))
        return 1;
    const float major = sqrtf(major2);
    const float minor = fmaxf(1, area / major);
    const int count = (int)ceilf(fminf((float)c->limit, major / minor));
    if (count < 2)
        return 1;
    float u = x >= y ? major2 - y : xy;
    float v = x >= y ? xy : major2 - x;
    const float length = sqrtf(u * u + v * v);
    if (!(length > 1e-8f) || !isfinite(length))
        return 1;
    const float spacing = major / (length * count);
    *span = fmaxf(minor, major / count);
    *step_x = u * spacing / t->width;
    *step_y = v * spacing / t->height;
    return count;
}
#endif
