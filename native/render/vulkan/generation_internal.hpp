#ifndef TENON_GENERATION_INTERNAL_HPP
#define TENON_GENERATION_INTERNAL_HPP
extern "C" {
#include "present.h"
#include "display.h"
}
#include "generation.h"
#include "cadence.h"
#include "ngx.h"
#ifndef TENON_NGX_MODULE
#include <nvsdk_ngx_helpers_dlssg_vk.h>
#endif
#include <SDL3/SDL_timer.h>
#include <cstdlib>
#include <new>
#include <memory>

struct Generation {
#ifndef TENON_NGX_MODULE
    NVSDK_NGX_Handle* feature;
    NVSDK_NGX_Parameter* parameters;
#endif
    Surface real, hudless, output, alpha;
    Surface *source, *base;
    bool blank_alpha;
    unsigned fixed, limit, target, hz;
    FrameCadence cadence;
    bool device;
    uint64_t presented, background, last_time;
    Camera previous;
    std::unique_ptr<char[]> capture;
    size_t digit;
    uint64_t requested;
};

bool generation_store(Gpu* g, Generation& gen, unsigned slot, bool direct);
bool generation_inputs(Gpu* g, Generation& gen);
void generation_pack(Surface& image, const Frame& frame);
#endif
