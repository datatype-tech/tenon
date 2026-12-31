#ifndef TENON_EMBREE_STATE_H
#define TENON_EMBREE_STATE_H
#include "refit.h"
#include <embree4/rtcore.h>

/** Per-thread visibility queries borrow committed handles and never use refit samples. */
struct Bvh {
    bool masked;
    RTCDevice device;
    RTCScene scene;
    RTCGeometry mesh;
    uint32_t primitive, triangles, refits;
    uintptr_t address;
    int64_t version;
    float fields[20];
    RefitSample reference[REFIT_SAMPLES];
};

#endif
