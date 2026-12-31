#ifndef TENON_LIVE_INTERPOLATION_H
#define TENON_LIVE_INTERPOLATION_H
#include "live.h"
#include "../../native/render/vulkan/cadence.h"

typedef struct {
    LiveInterpolation images;
    VkDeviceMemory memory[4];
    Storage exchange;
    unsigned pixels, alpha_slot;
    FrameCadence cadence;
    uint64_t ready, last;
    double previous;
    unsigned hz;
} Interpolation;

extern Interpolation sequence;
bool live_intermediate(void);
#endif
