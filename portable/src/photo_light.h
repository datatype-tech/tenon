#ifndef TENON_PORT_PHOTO_LIGHT_H
#define TENON_PORT_PHOTO_LIGHT_H
#include "photo_scene.h"

typedef struct {
    uint32_t hash;
    int index;
} Sequence;

static inline V3 white(void) {
    return vec(1, 1, 1);
}
static inline V3 black(void) {
    return vec(0, 0, 0);
}
static inline float peak(V3 c) {
    return fmaxf(c.x, fmaxf(c.y, c.z));
}

/** Rotate a pair of low discrepancy sequences per pixel and light. None of
 * the samples depend on the scheduling order of the render threads. */
static inline float uniform(Sequence s, uint32_t axis) {
    uint32_t step = axis & 1 ? 0x91e10da5u : 0xc13fa9a9u;
    uint32_t value = photo_hash(s.hash + axis * 0x9e3779b9u) + step * s.index;
    return (value >> 8) * (1.0f / 16777216);
}
static inline V3 disk(Sequence s, int axis) {
    float r = sqrtf(uniform(s, axis)), t = 6.28318530718f * uniform(s, axis + 1);
    return vec(r * cosf(t), r * sinf(t), sqrtf(sat(1 - r * r)));
}
static inline V3 tangent(V3 n) {
    return unit(cross(fabsf(n.y) < .99f ? vec(0, 1, 0) : vec(1, 0, 0), n));
}
static inline V3 local_frame(V3 n, V3 d) {
    V3 x = tangent(n);
    return add(add(scale(x, d.x), scale(cross(n, x), d.y)), scale(n, d.z));
}
static inline V3 fresnel(Paint paint, float angle) {
    V3 f0 = mix(scale(white(), paint.f0), paint.base, paint.metal);
    float t = paint.ior == 1 && paint.metal == 0 ? 0 : 1 - sat(angle);
    return mix(f0, white(), t * t * t * t * t);
}
static inline V3 diffuse(Paint p, V3 f) {
    return scale(multiply(p.base, sub(white(), f)), (1 - p.metal) * (1 - p.transmit));
}
static inline V3 shifted(PhotoSurface h) {
    float distance = fmaxf(fabsf(h.p.x), fmaxf(fabsf(h.p.y), fabsf(h.p.z)));
    return add(h.p, scale(h.geometric, fmaxf(4e-5f, 1.5e-6f * distance)));
}
/** Reflect at a critical angle, otherwise refract into the adjacent medium.
 * Return the residual dielectric throughput after the visible specular lobe. */
V3 absorb(V3 light, V3 sigma, float distance);
V3 glass_segment(V3 light, PhotoSurface h, V3 out, float distance);
V3 glass_step(PhotoSurface h, V3 dir, PhotoRay* next);
V3 glass_shadow(const PhotoMesh* mesh, PhotoRay ray, bool stochastic);
V3 photo_sky(V3 dir);
V3 photo_shade(const Photo* image, PhotoRay ray, PhotoHit hit, Sequence s, PhotoPixel* guide);
#endif
