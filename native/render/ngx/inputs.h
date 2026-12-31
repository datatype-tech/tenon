#ifndef TENON_NGX_INPUTS_H
#define TENON_NGX_INPUTS_H
#include "planes.h"
#include <nvsdk_ngx_helpers_vk.h>
#include <nvsdk_ngx_helpers_dlssd_vk.h>

/** Evaluation is synchronous with command recording. The referenced GPU images
 * must remain alive until the submission completes. Matrices exclude jitter. */
typedef struct {
    VkCommandBuffer cmd;
    NVSDK_NGX_Handle* feature;
    NVSDK_NGX_Parameter* parameters;
    NVSDK_NGX_Resource_VK *resources, *bias;
    unsigned width, height, reset;
    float x, y, ms;
    float *view, *clip;
} NvEvaluation;

static inline NVSDK_NGX_Result nv_reconstruct(const NvEvaluation* a) {
    NVSDK_NGX_Resource_VK* r = a->resources;
    NVSDK_NGX_Resource_VK* bias = a->bias;
    NVSDK_NGX_VK_DLSSD_Eval_Params params = {.pInColor = &r[INPUT_HDR],
                                             .pInOutput = &r[OUTPUT_HDR],
                                             .pInDepth = &r[INPUT_DEPTH],
                                             .pInBiasCurrentColorMask = bias,
                                             .pInMotionVectors = &r[INPUT_MOTION],
                                             .pInDiffuseAlbedo = &r[INPUT_DIFFUSE],
                                             .pInSpecularAlbedo = &r[INPUT_SPECULAR],
                                             .pInNormals = &r[INPUT_NORMAL],
                                             .pInSpecularHitDistance = &r[INPUT_DISTANCE],
                                             .pInWorldToViewMatrix = a->view,
                                             .pInViewToClipMatrix = a->clip,
                                             .InRenderSubrectDimensions = {a->width, a->height},
                                             .InJitterOffsetX = a->x,
                                             .InJitterOffsetY = a->y,
                                             .InMVScaleX = 1,
                                             .InMVScaleY = 1,
                                             .InReset = a->reset,
                                             .InPreExposure = 1,
                                             .InExposureScale = 1,
                                             .InFrameTimeDeltaInMsec = a->ms};
    return NGX_VULKAN_EVALUATE_DLSSD_EXT(a->cmd, a->feature, a->parameters, &params);
}

static inline NVSDK_NGX_Result nv_upscale(const NvEvaluation* a) {
    NVSDK_NGX_Resource_VK* r = a->resources;
    NVSDK_NGX_Resource_VK* bias = a->bias;
    NVSDK_NGX_VK_DLSS_Eval_Params params = {
        .Feature = {.pInColor = &r[INPUT_HDR], .pInOutput = &r[OUTPUT_HDR]},
        .pInDepth = &r[INPUT_DEPTH],
        .pInBiasCurrentColorMask = bias,
        .pInMotionVectors = &r[INPUT_MOTION],
        .InRenderSubrectDimensions = {a->width, a->height},
        .InJitterOffsetX = a->x,
        .InJitterOffsetY = a->y,
        .InMVScaleX = 1,
        .InMVScaleY = 1,
        .InReset = a->reset,
        .InPreExposure = 1,
        .InExposureScale = 1,
        .InFrameTimeDeltaInMsec = a->ms};
    return NGX_VULKAN_EVALUATE_DLSS_EXT(a->cmd, a->feature, a->parameters, &params);
}

#endif
