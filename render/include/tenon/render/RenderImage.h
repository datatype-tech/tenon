#pragma once

#include <stddef.h>
#include "tenon/render/RenderTypes.h"

#ifdef __cplusplus
extern "C" {
#endif

typedef enum TenonRenderAovFlags {
    TENON_RENDER_AOV_LINEAR_DEPTH = 1u << 0,
    TENON_RENDER_AOV_MOTION_VECTORS = 1u << 1,
    TENON_RENDER_AOV_NORMALS = 1u << 2,
    TENON_RENDER_AOV_ALBEDO = 1u << 3,
    TENON_RENDER_AOV_ROUGHNESS = 1u << 4,
    TENON_RENDER_AOV_SPECULAR_HIT_DISTANCE = 1u << 5
} TenonRenderAovFlags;

typedef struct TenonRenderImageDesc {
    uint32_t struct_size;
    TenonRenderExtent extent; /* Internal render resolution. */
    TenonRenderExtent output_extent; /* 0x0 means same as extent. */
    TenonRenderImageFormat format;
    uint32_t samples_per_pixel;
    uint32_t aov_flags;
} TenonRenderImageDesc;

typedef enum TenonRenderToneMapper {
    TENON_RENDER_TONE_MAPPER_ACES_FITTED = 1,
    TENON_RENDER_TONE_MAPPER_REINHARD = 2,
    TENON_RENDER_TONE_MAPPER_NONE = 3,
    /* Khronos PBR Neutral: preserves hue and saturation while rolling off
     * highlights; intended for natural daylight rather than film emulation. */
    TENON_RENDER_TONE_MAPPER_PBR_NEUTRAL = 4
} TenonRenderToneMapper;

typedef struct TenonRenderImageExportDesc {
    uint32_t struct_size;
    const char* path; /* UTF-8. Parent directory must exist. */
    int compression_level; /* PNG lossless compression, 0..9. */
    int overwrite; /* 0 rejects an existing destination. */
    TenonRenderToneMapper tone_mapper;
    float exposure_ev;
} TenonRenderImageExportDesc;

typedef struct TenonRenderImage TenonRenderImage;

TENON_API TenonRenderImage* tenon_render_image_create(const TenonRenderImageDesc* desc);
TENON_API void tenon_render_image_destroy(TenonRenderImage* image);
TENON_API TenonResult tenon_render_image_export(
    const TenonRenderImage* image, const TenonRenderImageExportDesc* desc);
/* Tightly packed top-to-bottom RGBA, 4 bytes or 4 floats per pixel. */
TENON_API TenonResult tenon_render_image_get_pixels(
    const TenonRenderImage* image, void* pixels, size_t pixel_bytes);
TENON_API TenonResult tenon_render_image_get_desc(
    const TenonRenderImage* image, TenonRenderImageDesc* out_desc);

/* AOV channels: depth 1, motion 2, normals 3, albedo 4, roughness 1,
 * specular hit distance 1. The returned pointer is image-owned and remains
 * valid until the next render or destroy. */
typedef struct TenonRenderAovView {
    uint32_t struct_size;
    uint32_t flags;
    TenonRenderExtent extent;
    uint32_t channel_count;
    const float* pixels;
} TenonRenderAovView;

TENON_API TenonResult tenon_render_image_get_aov(
    const TenonRenderImage* image, uint32_t aov_flag,
    TenonRenderAovView* out_view);

#ifdef __cplusplus
}
#endif
