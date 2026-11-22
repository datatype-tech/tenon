#pragma once

#include <stdint.h>
#include "tenon/render/RenderTypes.h"

#ifdef __cplusplus
extern "C" {
#endif

/* Temporal reconstruction input contract. Matrices are row-major and use
 * row vectors. Jitter and motion vectors are measured in input pixels. */
typedef struct TenonRenderMatrix4x4 { float m[16]; } TenonRenderMatrix4x4;
typedef struct TenonRenderTemporalFrame {
    uint32_t struct_size;
    uint64_t frame_index;
    TenonRenderExtent input_extent;
    TenonRenderExtent output_extent;
    float jitter_x_pixels;
    float jitter_y_pixels;
    float motion_vector_scale_x;
    float motion_vector_scale_y;
    float exposure;
    uint32_t reset_history;
    TenonRenderMatrix4x4 world_to_view;
    TenonRenderMatrix4x4 view_to_clip;
    TenonRenderMatrix4x4 previous_world_to_view;
    TenonRenderMatrix4x4 previous_view_to_clip;
} TenonRenderTemporalFrame;

typedef struct TenonRenderTemporalInputs {
    uint32_t struct_size;
    const void* hdr_color_rgba16f;
    const void* device_depth;
    const void* motion_vectors_rg16f;
    const void* normals_rg16f;
    const void* albedo_rgba8;
    const void* roughness_r8;
    const void* specular_hit_distance_r16f;
} TenonRenderTemporalInputs;

typedef enum TenonRenderTemporalFeature {
    TENON_RENDER_TEMPORAL_OFF = 0,
    TENON_RENDER_TEMPORAL_TAA = 1,
    TENON_RENDER_TEMPORAL_DENOISER = 2,
    TENON_RENDER_TEMPORAL_DLSS_SUPER_RESOLUTION = 3,
    TENON_RENDER_TEMPORAL_DLSS_RAY_RECONSTRUCTION = 4
} TenonRenderTemporalFeature;

/* SDK resources remain backend-owned. This POD contract can be mapped to
 * NVIDIA Streamline later without changing camera, frame or image APIs. */
typedef struct TenonRenderTemporalDesc {
    uint32_t struct_size;
    TenonRenderTemporalFeature feature;
    TenonRenderExtent output_extent;
    float sharpness;
    int auto_exposure;
} TenonRenderTemporalDesc;

#ifdef __cplusplus
}
#endif
