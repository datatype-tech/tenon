#ifndef TENON_LIVE_TRACE_H
#define TENON_LIVE_TRACE_H
#include "photo_light.h"

// World-space ray queries for the current simulation step. The frame owner
// publishes the BVH before starting any workers and only mutates it at join.
extern PhotoMesh world;
extern int trace_quality, trace_idle;
extern bool trace_stationary;
extern uint32_t geometry_revision;
typedef struct {
    float dx, dy, u, v;
    V3 blocked;
} EmitterSample;
EmitterSample trace_emitter(uint32_t x, uint32_t y, int tap);
V3 trace_lighting(PhotoSurface hit, V3 eye, bool bounce, EmitterSample* sample);
bool trace_secondary(V3 origin, V3 dir, V3* light, float* distance);
float trace_visibility(PhotoSurface hit, V3 light, float limit);
typedef struct {
    V3 amount;
    bool valid;
} ShadowLoss;
V3 trace_pixel(float x, float y, int tap, float* depth, ShadowLoss* loss);
V3 trace_integrate(int x, int y, int frame, int tracking, int mode, float* depth, uint32_t* loss);
bool trace_spread(int mode);
void trace_shadows(const uint32_t* source, const uint32_t* loss, int step);
static inline V3 trace_tone(V3 c) {
    const float r = fmaxf(c.x, 0), g = fmaxf(c.y, 0), b = fmaxf(c.z, 0);
    return vec(255 * sqrtf(r / (.81f + r)), 255 * sqrtf(g / (.81f + g)),
               255 * sqrtf(b / (.81f + b)));
}
#endif
