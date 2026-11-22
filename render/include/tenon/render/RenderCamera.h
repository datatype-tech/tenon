#pragma once

#include <stdint.h>

#include "tenon/render/RenderTypes.h"

#ifdef __cplusplus
extern "C" {
#endif

typedef struct TenonRenderCameraDesc {
    uint32_t struct_size;
    TenonRenderVec3 position;
    TenonRenderVec3 target;
    TenonRenderVec3 up;
    float vertical_fov_degrees;
    float near_distance;
    float far_distance;
    float orthographic_height;
    TenonRenderProjection projection;
} TenonRenderCameraDesc;

typedef struct TenonRenderCamera TenonRenderCamera;

TENON_API TenonRenderCamera* tenon_render_camera_create(
    const TenonRenderCameraDesc* desc);
TENON_API void tenon_render_camera_destroy(TenonRenderCamera* camera);
TENON_API TenonResult tenon_render_camera_set_desc(
    TenonRenderCamera* camera, const TenonRenderCameraDesc* desc);
TENON_API TenonResult tenon_render_camera_get_desc(
    const TenonRenderCamera* camera, TenonRenderCameraDesc* out_desc);
TENON_API TenonResult tenon_render_camera_set_look_at(
    TenonRenderCamera* camera, TenonRenderVec3 position,
    TenonRenderVec3 target, TenonRenderVec3 up);
TENON_API TenonResult tenon_render_camera_set_projection(
    TenonRenderCamera* camera, TenonRenderProjection projection,
    float vertical_fov_degrees, float orthographic_height,
    float near_distance, float far_distance);

#ifdef __cplusplus
}
#endif
