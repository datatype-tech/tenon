#ifndef TENON_TRACE_HOLD_H
#define TENON_TRACE_HOLD_H
#include "sampling.h"
#include "photo_scene.h"
#include "gpu.h"

/** Fixed-camera CPU rays only. Each measured slot has exactly one writer.
 * Keep either the exact first intersection or opaque direct illumination. */
enum { HELD_SKY = -1, HELD_LIGHT = -2 };
typedef struct {
    PhotoHit hit;
    V3 color;
} HeldRay;

void hold_prepare(TraceGrid grid, bool active);
void hold_release(void);
void hold_gpu(PortPacket* p);
HeldRay* hold_slot(int x, int y);
bool hold_matches(const HeldRay* saved, PhotoRay ray);
#endif
