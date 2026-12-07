#pragma once

#include "tenon/render/RenderCamera.h"
#include "tenon/render/RenderGeometry.h"
#include "tenon/render/RenderImage.h"
#include "tenon/render/RenderLight.h"
#include "tenon/render/RenderMaterial.h"
#include "tenon/render/RenderSky.h"
#include "tenon/render/RenderTemporal.h"

#ifdef __cplusplus
extern "C" {
#endif

typedef struct TenonRenderOfflineDesc {
    uint32_t struct_size;
    TenonRenderPath path; /* Explicit backend selection, no silent fallback. */
    int enable_validation;
    uint32_t worker_count; /* CPU workers, 0 selects available processors. */
    int enable_denoising; /* Requests normal/albedo AOVs internally. */
} TenonRenderOfflineDesc;

typedef struct TenonRenderFrameDesc {
    uint32_t struct_size;
    const TenonRenderGeometryLibrary* geometry;
    const TenonRenderMaterialLibrary* materials;
    const TenonRenderCameraDesc* camera;
    const TenonRenderLight* lights;
    uint32_t light_count;
    TenonRenderVec3 environment; /* Constant radiance used when `sky` is null. */
    const TenonRenderSky* sky;
    uint32_t random_seed;
    float exposure_ev;
    uint64_t frame_index;
    const TenonRenderCameraDesc* previous_camera;
    float jitter_x_pixels;
    float jitter_y_pixels;
    int reset_temporal_history;
    uint32_t cluster_grid_x; /* 0 selects the renderer default per axis. */
    uint32_t cluster_grid_y;
    uint32_t cluster_grid_z;
    uint32_t max_path_depth; /* 0 selects a backend default. */
    const TenonRenderCameraLensDesc* lens; /* NULL disables the lens. */
} TenonRenderFrameDesc;

typedef struct TenonRenderOffline TenonRenderOffline;

/* Standalone context with no Engine, SDL, window, surface, or swapchain. */
TENON_API TenonRenderOffline* tenon_render_offline_create(
    const TenonRenderOfflineDesc* desc);
TENON_API void tenon_render_offline_destroy(TenonRenderOffline* offline);
TENON_API TenonResult tenon_render_offline_render(
    TenonRenderOffline* offline, const TenonRenderFrameDesc* frame,
    TenonRenderImage* out_image);
TENON_API TenonResult tenon_render_offline_render_to_file(
    TenonRenderOffline* offline, const TenonRenderFrameDesc* frame,
    const TenonRenderImageDesc* image_desc,
    const TenonRenderImageExportDesc* export_desc);
TENON_API TenonResult tenon_render_offline_get_features(
    const TenonRenderOffline* offline, TenonRenderFeatureSet* out_features);

#ifdef __cplusplus
}
#endif
