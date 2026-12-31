#ifndef TENON_LIVE_TRACE_H
#define TENON_LIVE_TRACE_H
#include "photo_light.h"

/** World-space ray queries for the current simulation step. The frame owner
 * publishes the BVH before starting any workers and only mutates it at join. */
extern PhotoMesh world;
extern int trace_quality, trace_idle;
extern bool trace_stationary, trace_unchanged;
extern uint32_t geometry_revision;
typedef struct {
    float dx, dy, u, v;
    V3 blocked;
    unsigned gloss;
    uint32_t x, y, tap;
} EmitterSample;
EmitterSample trace_emitter(uint32_t x, uint32_t y, int tap);
V3 trace_specular(PhotoSurface h, V3 eye, float nv, V3 f, bool bounce, EmitterSample* sample);
V3 trace_lighting(PhotoSurface hit, V3 eye, bool bounce, EmitterSample* sample);
bool trace_secondary(V3 origin, V3 dir, V3* light, float* distance);
V3 trace_glass(PhotoSurface hit, V3 incoming);
V3 trace_visibility(PhotoSurface hit, V3 light, float limit);
typedef struct {
    V3 amount;
    unsigned gloss;
    bool valid;
} LightingDelta;
static inline bool trace_reflective(Paint m, float nv) {
    return m.transmit > 0 || m.metal > .2f || m.rough < .12f ||
           (trace_quality == 2 && m.rough < .48f && (nv < .6f || m.rough < .24f));
}
V3 trace_pixel(float x, float y, int tap, float* depth, LightingDelta* change, V3* offset);
V3 trace_integrate(int x, int y, int frame, int tracking, int mode, float* depth, uint32_t* guide,
                   V3* offset);
V3 trace_accumulate(uint32_t pixel, float z, int frame, V3 sample, float* depth);
bool trace_spread(int mode);
/** Nearby reflections can add light too. Store the unoccluded reference
 * so the residual can have either sign. The high byte partitions distinct
 * reflection widths. A zero word excludes mixed/transparent surfaces. */
static inline uint32_t pack_reference(V3 c, float group) {
    return (color(add(c, vec(.5f, .5f, .5f))) & 0xffffffu) | ((unsigned)(group + .5f) << 24);
}
static inline V3 trace_tone(V3 c) {
    const float r = fmaxf(c.x, 0), g = fmaxf(c.y, 0), b = fmaxf(c.z, 0);
    return vec(255 * sqrtf(r / (.81f + r)), 255 * sqrtf(g / (.81f + g)),
               255 * sqrtf(b / (.81f + b)));
}
#endif
