#ifndef TENON_NGX_MEMORY_H
#define TENON_NGX_MEMORY_H
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <vulkan/vulkan_core.h>
#include <nvsdk_ngx_vk.h>
#include <nvsdk_ngx_defs_dlssd.h>
#include <nvsdk_ngx_defs_dlssg.h>

/** Optional statistics must never change feature selection or the rendering result. */
typedef struct {
    NVSDK_NGX_Result result;
    unsigned long long bytes;
} TenonNgxMemory;

/** Read the driver allocation counter only after successful feature creation.
 * The capability object owns the callback and its output fields.
 */
static inline TenonNgxMemory tenon_ngx_usage(NVSDK_NGX_Parameter* caps, bool rr) {
    TenonNgxMemory info = {NVSDK_NGX_Result_FAIL_OutOfDate, 0};
    const char* key = NVSDK_NGX_Parameter_DLSSGetStatsCallback;
#ifdef NVSDK_NGX_Parameter_DLSSDGetStatsCallback
    if (rr)
        key = NVSDK_NGX_Parameter_DLSSDGetStatsCallback;
#else
    if (rr)
        return info;
#endif
    void* raw = NULL;
    info.result = NVSDK_NGX_Parameter_GetVoidPointer(caps, key, &raw);
    if (NVSDK_NGX_FAILED(info.result))
        return info;
    if (!raw) {
        info.result = NVSDK_NGX_Result_FAIL_OutOfDate;
        return info;
    }
    PFN_NVSDK_NGX_DLSS_GetStatsCallback callback;
    _Static_assert(sizeof(callback) == sizeof(raw), "NGX callback size");
    memcpy(&callback, &raw, sizeof(callback));
    info.result = callback(caps);
    if (NVSDK_NGX_SUCCEED(info.result))
        info.result =
            NVSDK_NGX_Parameter_GetULL(caps, NVSDK_NGX_Parameter_SizeInBytes, &info.bytes);
    return info;
}

/** Estimate the frame generation footprint at the maximum input extent. The
 * motion and depth guides are lower resolution than the two display inputs.
 */
static inline TenonNgxMemory tenon_ngx_estimate(NVSDK_NGX_Parameter* caps, unsigned w, unsigned h,
                                                unsigned ow, unsigned oh, bool alpha) {
    TenonNgxMemory info = {NVSDK_NGX_Result_FAIL_OutOfDate, 0};
#ifdef NVSDK_NGX_DLSSG_Parameter_EstimateVRAMCallback
    void* raw = NULL;
    info.result = NVSDK_NGX_Parameter_GetVoidPointer(
        caps, NVSDK_NGX_DLSSG_Parameter_EstimateVRAMCallback, &raw);
    if (NVSDK_NGX_FAILED(info.result))
        return info;
    if (!raw) {
        info.result = NVSDK_NGX_Result_FAIL_OutOfDate;
        return info;
    }
    PFN_NVSDK_NGX_DLSSG_EstimateVRAMCallback callback;
    _Static_assert(sizeof(callback) == sizeof(raw), "NGX callback size");
    memcpy(&callback, &raw, sizeof(callback));
    size_t bytes = 0;
    info.result = callback(w, h, ow, oh, VK_FORMAT_R8G8B8A8_UNORM, VK_FORMAT_R32G32_SFLOAT,
                           VK_FORMAT_R32_SFLOAT, VK_FORMAT_R8G8B8A8_UNORM,
                           alpha ? VK_FORMAT_R8_UNORM : VK_FORMAT_UNDEFINED, &bytes);
    info.bytes = bytes;
#else
    (void)caps;
    (void)w;
    (void)h;
    (void)ow;
    (void)oh;
    (void)alpha;
#endif
    return info;
}

/** Never publish a failed read as a zero-byte measurement. */
static inline void tenon_ngx_memory_record(const char* feature, const char* kind,
                                           TenonNgxMemory info) {
    if (NVSDK_NGX_SUCCEED(info.result))
        fprintf(stderr, "Tenon NGX: vram=%s %s=%llu query=0x00000000\n", feature, kind, info.bytes);
    else
        fprintf(stderr, "Tenon NGX: vram=%s %s=unknown query=0x%08x\n", feature, kind,
                (unsigned)info.result);
}

static inline void tenon_ngx_memory(NVSDK_NGX_Parameter* caps, bool rr, bool fg, bool alpha,
                                    unsigned w, unsigned h, unsigned ow, unsigned oh) {
    if (!caps || !getenv("TENON_NGX_TRACE"))
        return;
    tenon_ngx_memory_record(rr ? "rr" : "sr", "allocated", tenon_ngx_usage(caps, rr));
    if (fg)
        tenon_ngx_memory_record("fg", "estimated", tenon_ngx_estimate(caps, w, h, ow, oh, alpha));
}
#endif
