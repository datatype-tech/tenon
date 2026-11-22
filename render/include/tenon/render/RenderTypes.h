#pragma once

#include <stdint.h>
#include "tenon/TenonApi.h"

#ifdef __cplusplus
extern "C" {
#endif

/* Right-handed coordinates, +Y up, distances in scene units.
 * Quaternions are normalized on input. Transform order is scale, rotate, move. */
typedef struct TenonRenderVec2 { float x, y; } TenonRenderVec2;
typedef struct TenonRenderVec3 { float x, y, z; } TenonRenderVec3;
typedef struct TenonRenderQuaternion { float x, y, z, w; } TenonRenderQuaternion;
typedef struct TenonRenderTransform {
    TenonRenderVec3 position;
    TenonRenderQuaternion rotation;
    TenonRenderVec3 scale;
} TenonRenderTransform;
typedef struct TenonRenderExtent { uint32_t width, height; } TenonRenderExtent;

typedef enum TenonRenderProjection {
    TENON_RENDER_PROJECTION_PERSPECTIVE = 1,
    TENON_RENDER_PROJECTION_ORTHOGRAPHIC = 2
} TenonRenderProjection;

typedef enum TenonRenderPath {
    TENON_RENDER_PATH_CPU_REFERENCE_RAY_TRACING = 1,
    TENON_RENDER_PATH_VULKAN_RAY_TRACING = 2
} TenonRenderPath;

typedef enum TenonRenderImageFormat {
    TENON_RENDER_IMAGE_RGBA8_UNORM = 1,
    TENON_RENDER_IMAGE_RGBA32_FLOAT = 2
} TenonRenderImageFormat;

typedef enum TenonRenderFeatureFlags {
    TENON_RENDER_FEATURE_RAY_TRACED_SHADOWS = 1u << 0,
    TENON_RENDER_FEATURE_CLUSTERED_LIGHTING = 1u << 1,
    TENON_RENDER_FEATURE_BINDLESS_RESOURCES = 1u << 2,
    TENON_RENDER_FEATURE_GPU_DRIVEN_INSTANCES = 1u << 3,
    TENON_RENDER_FEATURE_TEMPORAL_RECONSTRUCTION = 1u << 4,
    TENON_RENDER_FEATURE_DENOISING = 1u << 5,
    TENON_RENDER_FEATURE_SUPERSAMPLING = 1u << 6,
    TENON_RENDER_FEATURE_AOVS = 1u << 7,
    /* Denoising executes on the GPU and keeps the frame device-resident. */
    TENON_RENDER_FEATURE_GPU_DENOISING = 1u << 8
} TenonRenderFeatureFlags;

typedef struct TenonRenderFeatureSet {
    uint32_t struct_size;
    uint32_t flags; /* Implemented, runtime-verified capabilities only. */
    char device_name[TENON_DEVICE_NAME_SIZE];
} TenonRenderFeatureSet;

#ifdef __cplusplus
}
#endif
