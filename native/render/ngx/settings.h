#ifndef TENON_NGX_SETTINGS_H
#define TENON_NGX_SETTINGS_H
#include <string.h>
#include "../dlss_plan.h"
#include <nvsdk_ngx_helpers_vk.h>
#include <nvsdk_ngx_helpers_dlssd_vk.h>

/** @param index Validated one-based Tenon preset. */
static inline NVSDK_NGX_PerfQuality_Value nv_quality(unsigned index) {
    static const NVSDK_NGX_PerfQuality_Value presets[] = {
        NVSDK_NGX_PerfQuality_Value_MaxQuality, NVSDK_NGX_PerfQuality_Value_Balanced,
        NVSDK_NGX_PerfQuality_Value_MaxPerf, NVSDK_NGX_PerfQuality_Value_UltraPerformance,
        NVSDK_NGX_PerfQuality_Value_DLAA};
    return presets[index - 1];
}

/** Vulkan exposes separate optimum callbacks for Super Resolution and Ray Reconstruction. */
static inline NVSDK_NGX_Result nv_optimum(NVSDK_NGX_Parameter* caps, bool rr,
                                          NVSDK_NGX_PerfQuality_Value quality, unsigned ow,
                                          unsigned oh, DlssRange* range) {
    const char* name = rr ? NVSDK_NGX_Parameter_DLSSDOptimalSettingsCallback
                          : NVSDK_NGX_Parameter_DLSSOptimalSettingsCallback;
    void* callback = NULL;
    NVSDK_NGX_Result result = NVSDK_NGX_Parameter_GetVoidPointer(caps, name, &callback);
    if (!NVSDK_NGX_SUCCEED(result))
        return result;
    if (!callback)
        return NVSDK_NGX_Result_FAIL_FeatureNotSupported;
    NVSDK_NGX_Parameter_SetUI(caps, NVSDK_NGX_Parameter_Width, ow);
    NVSDK_NGX_Parameter_SetUI(caps, NVSDK_NGX_Parameter_Height, oh);
    NVSDK_NGX_Parameter_SetI(caps, NVSDK_NGX_Parameter_PerfQualityValue, quality);
    NVSDK_NGX_Parameter_SetI(caps, NVSDK_NGX_Parameter_RTXValue, 0);
    PFN_NVSDK_NGX_DLSS_GetOptimalSettingsCallback query;
    _Static_assert(sizeof(query) == sizeof(callback), "NGX callback pointer size");
    memcpy(&query, &callback, sizeof(query));
    result = query(caps);
    if (!NVSDK_NGX_SUCCEED(result))
        return result;
    NVSDK_NGX_Parameter_GetUI(caps, NVSDK_NGX_Parameter_OutWidth, &range->w);
    NVSDK_NGX_Parameter_GetUI(caps, NVSDK_NGX_Parameter_OutHeight, &range->h);
    NVSDK_NGX_Parameter_GetUI(caps, NVSDK_NGX_Parameter_DLSS_Get_Dynamic_Min_Render_Width,
                              &range->min_w);
    NVSDK_NGX_Parameter_GetUI(caps, NVSDK_NGX_Parameter_DLSS_Get_Dynamic_Min_Render_Height,
                              &range->min_h);
    NVSDK_NGX_Parameter_GetUI(caps, NVSDK_NGX_Parameter_DLSS_Get_Dynamic_Max_Render_Width,
                              &range->max_w);
    NVSDK_NGX_Parameter_GetUI(caps, NVSDK_NGX_Parameter_DLSS_Get_Dynamic_Max_Render_Height,
                              &range->max_h);
    return result;
}

/** Apply one SDK hint before feature creation. NGX can override it on a given driver. */
static inline void nv_model(NVSDK_NGX_Parameter* parameters, bool rr, unsigned index,
                            unsigned model) {
    if (!model || !index || index > 5)
        return;
    static const char* const sr[] = {NVSDK_NGX_Parameter_DLSS_Hint_Render_Preset_Quality,
                                     NVSDK_NGX_Parameter_DLSS_Hint_Render_Preset_Balanced,
                                     NVSDK_NGX_Parameter_DLSS_Hint_Render_Preset_Performance,
                                     NVSDK_NGX_Parameter_DLSS_Hint_Render_Preset_UltraPerformance,
                                     NVSDK_NGX_Parameter_DLSS_Hint_Render_Preset_DLAA};
    static const char* const ray[] = {
        NVSDK_NGX_Parameter_RayReconstruction_Hint_Render_Preset_Quality,
        NVSDK_NGX_Parameter_RayReconstruction_Hint_Render_Preset_Balanced,
        NVSDK_NGX_Parameter_RayReconstruction_Hint_Render_Preset_Performance,
        NVSDK_NGX_Parameter_RayReconstruction_Hint_Render_Preset_UltraPerformance,
        NVSDK_NGX_Parameter_RayReconstruction_Hint_Render_Preset_DLAA};
    NVSDK_NGX_Parameter_SetUI(parameters, (rr ? ray : sr)[index - 1], model - 'A' + 1);
}

/** Both clients bind the same guide layout and use pixel velocities without jitter. */
static inline NVSDK_NGX_Result nv_create(VkDevice device, VkCommandBuffer cmd,
                                         NVSDK_NGX_Handle** handle, NVSDK_NGX_Parameter* parameters,
                                         bool rr, bool hdr, unsigned w, unsigned h, unsigned ow,
                                         unsigned oh, NVSDK_NGX_PerfQuality_Value q) {
    const int flags =
        NVSDK_NGX_DLSS_Feature_Flags_MVLowRes |
        (hdr ? NVSDK_NGX_DLSS_Feature_Flags_IsHDR | NVSDK_NGX_DLSS_Feature_Flags_AutoExposure : 0);
    if (rr) {
        NVSDK_NGX_DLSSD_Create_Params settings = {
            .InDenoiseMode = NVSDK_NGX_DLSS_Denoise_Mode_DLUnified,
            .InRoughnessMode = NVSDK_NGX_DLSS_Roughness_Mode_Packed,
            .InUseHWDepth = NVSDK_NGX_DLSS_Depth_Type_HW,
            .InWidth = w,
            .InHeight = h,
            .InTargetWidth = ow,
            .InTargetHeight = oh,
            .InPerfQualityValue = q,
            .InFeatureCreateFlags = flags};
        return NGX_VULKAN_CREATE_DLSSD_EXT1(device, cmd, 1, 1, handle, parameters, &settings);
    } else {
        NVSDK_NGX_DLSS_Create_Params settings = {.Feature = {w, h, ow, oh, q},
                                                 .InFeatureCreateFlags = flags};
        return NGX_VULKAN_CREATE_DLSS_EXT1(device, cmd, 1, 1, handle, parameters, &settings);
    }
}

#endif
