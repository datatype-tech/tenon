#ifndef TENON_NGX_CAPABILITIES_H
#define TENON_NGX_CAPABILITIES_H
#include <vulkan/vulkan_core.h>
#include <nvsdk_ngx_vk.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>

/** Driver requirements belong to a specific feature on the selected adapter.
 * Older providers may omit individual keys. A missing flag must not be read as false.
 */
typedef struct {
    int available, update;
    unsigned major, minor;
    uint32_t init, query;
} TenonCapability;

typedef struct {
    const char *label, *available, *update, *major, *minor, *init;
} TenonCapabilityKeys;

#define TENON_CAP_FIELDS(kind, label)                                                              \
    {                                                                                              \
        label, kind ".Available", kind ".NeedsUpdatedDriver", kind ".MinDriverVersionMajor",       \
            kind ".MinDriverVersionMinor", kind ".FeatureInitResult"                               \
    }

static const TenonCapabilityKeys tenon_sr = TENON_CAP_FIELDS("SuperSampling", "sr");
static const TenonCapabilityKeys tenon_rr = TENON_CAP_FIELDS("SuperSamplingDenoising", "rr");
static const TenonCapabilityKeys tenon_fg = TENON_CAP_FIELDS("FrameGeneration", "fg");
#undef TENON_CAP_FIELDS

/** @return Tri-state availability, optional driver metadata and the original SDK error. */
static inline TenonCapability tenon_query_capability(NVSDK_NGX_Parameter* caps,
                                                     const TenonCapabilityKeys* keys) {
    TenonCapability info = {.available = -1, .update = -1};
    if (!caps) {
        info.query = NVSDK_NGX_Result_FAIL_InvalidParameter;
        return info;
    }
    int value = 0;
    NVSDK_NGX_Result query = NVSDK_NGX_Parameter_GetI(caps, keys->available, &value);
    if (NVSDK_NGX_SUCCEED(query))
        info.available = !!value;
    else
        info.query = query;
    if (NVSDK_NGX_SUCCEED(NVSDK_NGX_Parameter_GetI(caps, keys->update, &value)))
        info.update = !!value;
    if (NVSDK_NGX_SUCCEED(NVSDK_NGX_Parameter_GetI(caps, keys->init, &value)))
        info.init = (uint32_t)value;
    unsigned major = 0, minor = 0;
    if (NVSDK_NGX_SUCCEED(NVSDK_NGX_Parameter_GetUI(caps, keys->major, &major)) && major &&
        NVSDK_NGX_SUCCEED(NVSDK_NGX_Parameter_GetUI(caps, keys->minor, &minor))) {
        info.major = major;
        info.minor = minor;
    }
    return info;
}

/** @return Zero only when NGX explicitly reports the feature available. */
static inline uint32_t tenon_require_capability(NVSDK_NGX_Parameter* caps,
                                                const TenonCapabilityKeys* keys) {
    const TenonCapability info = tenon_query_capability(caps, keys);
    if (info.available != 1 || getenv("TENON_NGX_TRACE")) {
        fprintf(stderr,
                "Tenon NGX: capability=%s available=%d update=%d minimum=%u.%02u "
                "init=0x%08x query=0x%08x\n",
                keys->label, info.available, info.update, info.major, info.minor,
                (unsigned)info.init, (unsigned)info.query);
        if (info.update == 1)
            fputs("Tenon NGX: update NVIDIA driver\n", stderr);
    }
    if (info.available == 1)
        return 0;
    if (info.query)
        return info.query;
    return NVSDK_NGX_SUCCEED(info.init) ? (uint32_t)NVSDK_NGX_Result_FAIL_FeatureNotSupported
                                        : info.init;
}

/** Query both requested capabilities even if the primary feature is unavailable. */
static inline uint32_t tenon_require_features(NVSDK_NGX_Parameter* caps, int rr, int fg) {
    uint32_t primary = tenon_require_capability(caps, rr ? &tenon_rr : &tenon_sr);
    uint32_t generation = fg ? tenon_require_capability(caps, &tenon_fg) : 0;
    return primary ? primary : generation;
}
#endif
