/*
 * Tenon Mortis: the ray tracing arm of Tenon.
 *
 * Mortis is the mortise (卯眼), the receiving structure; a ray enters it and
 * returns radiance. The module is not a raster fallback: it requires a Vulkan
 * device with acceleration structures and ray tracing pipelines.
 *
 * The module borrows the renderer's VkDevice, swapchain and queue. It owns its
 * own acceleration structures, pipeline, shader binding table and offscreen
 * radiance target. Destroy the TenonMortis before the TenonRenderer.
 */
#ifndef TENON_TENON_MORTIS_H
#define TENON_TENON_MORTIS_H

#include <stddef.h>
#include <stdint.h>

#include "tenon/TenonEngine.h"

#ifdef __cplusplus
extern "C" {
#endif

typedef struct TenonMortis TenonMortis;

typedef struct TenonMortisDesc {
    uint32_t struct_size;
    /* 0 selects the module default (1 bounce for the first triangle path). */
    uint32_t max_ray_recursion_depth;
} TenonMortisDesc;

typedef struct TenonMortisCapabilities {
    uint32_t struct_size;
    int ray_tracing_supported;
    uint32_t max_ray_recursion_depth;
    uint32_t shader_group_handle_size;
    uint32_t shader_group_handle_alignment;
    uint32_t shader_group_base_alignment;
    uint64_t max_geometry_count;
    uint64_t max_instance_count;
    uint64_t max_primitive_count;
    uint32_t max_ray_dispatch_invocation_count;
    uint32_t max_hit_attribute_size;
} TenonMortisCapabilities;

TENON_API TenonResult tenon_renderer_mortis_capabilities(
    const TenonRenderer* renderer, TenonMortisCapabilities* out_capabilities);

TENON_API TenonMortis* tenon_mortis_create(TenonRenderer* renderer,
                                        const TenonMortisDesc* desc);
TENON_API void tenon_mortis_destroy(TenonMortis* mortis);
TENON_API TenonResult tenon_mortis_trace(TenonMortis* mortis);

/* Renders the same PBR/light/sky frame as the offline GPU path into the
 * attached window. Image extent 0x0 selects the window extent; output extent
 * 0x0 selects the same extent. The window path does not expose AOV readback;
 * use the offline GPU path for AOVs and denoising. */
TENON_API TenonResult tenon_mortis_render_frame(
    TenonMortis* mortis, const TenonRenderFrameDesc* frame,
    const TenonRenderImageDesc* image_desc);

TENON_API TenonResult tenon_mortis_read_pixels(TenonMortis* mortis, void* pixels,
                                           size_t pixel_bytes,
                                           uint32_t* out_width,
                                           uint32_t* out_height);

#ifdef __cplusplus
}
#endif

#endif /* TENON_TENON_MORTIS_H */
