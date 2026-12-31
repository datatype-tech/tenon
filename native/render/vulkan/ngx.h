#ifndef TENON_NGX_H
#define TENON_NGX_H
#include "reconstruction.h"
#include "generation.h"
#include "../dlss_resolution.h"
#ifdef TENON_NGX_MODULE
#include "../ngx/live.h"
#else
#include <nvsdk_ngx_helpers_vk.h>
#include <nvsdk_ngx_defs_dlssd.h>
#include <nvsdk_ngx_defs_dlssg.h>
#endif

/** One device owns all feature handles. Capabilities and evaluation parameters have separate lifetimes. */
typedef struct Ngx {
#ifdef TENON_NGX_MODULE
    const LiveApi* api;
    LiveFrame frame;
    bool feature;
#else
    NVSDK_NGX_Handle* feature;
    NVSDK_NGX_Parameter *parameters, *capabilities;
#endif
    bool initialized, first, reset;
    unsigned model;
    uint64_t serial, feedback;
    Reconstruction bridge;
    DlssResolution resolution;
    struct Generation* generation;
} Ngx;

#ifdef TENON_NGX_MODULE
static inline bool ngx_ok(uint32_t result, const char* operation) {
    if (!result)
        return true;
    fprintf(stderr, "Tenon NGX module: %s failed (0x%08x)\n", operation, (unsigned)result);
    return false;
}

static inline LiveImage ngx_image(const Surface* s) {
    LiveImage image = {s->image, s->view, s->format, s->extent.width, s->extent.height};
    return image;
}

bool ngx_module_range(Gpu* g, unsigned index, unsigned ow, unsigned oh, DlssRange* range);
bool ngx_module_create(Gpu* g, unsigned preset, unsigned w, unsigned h, unsigned ow, unsigned oh);
bool ngx_module_evaluate(Gpu* g, const Frame* f, double seconds);
#else
static inline bool ngx_ok(NVSDK_NGX_Result result, const char* operation) {
    if (NVSDK_NGX_SUCCEED(result))
        return true;
    fprintf(stderr, "Tenon NGX: %s failed (0x%08x)\n", operation, (unsigned)result);
    return false;
}

static inline NVSDK_NGX_Resource_VK ngx_resource(const Surface* s, bool storage) {
    return NVSDK_NGX_Create_ImageView_Resource_VK(s->view, s->image, s->range, s->format,
                                                  s->extent.width, s->extent.height, storage);
}

#endif

void ngx_release(Gpu* g);
bool ngx_configure(Gpu* g, unsigned mode, unsigned multiplier, unsigned target, unsigned width,
                   unsigned height, unsigned input_width, unsigned input_height);

#endif
