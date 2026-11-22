#pragma once

#include "tenon/render/RenderTypes.h"

#ifdef __cplusplus
extern "C" {
#endif

typedef enum TenonRenderLightType {
    TENON_RENDER_LIGHT_DIRECTIONAL = 1,
    TENON_RENDER_LIGHT_POINT = 2,
    TENON_RENDER_LIGHT_SPOT = 3
} TenonRenderLightType;

/* Directional lights use `direction` (from light toward the scene) and
 * `intensity` as irradiance. Point and spot lights use `position` and
 * `intensity` as luminous intensity in candela. `range` is in scene units;
 * zero means unbounded. Spot angles are full cone angles in degrees. */
typedef struct TenonRenderLight {
    uint32_t struct_size;
    TenonRenderLightType type;
    TenonRenderVec3 position;
    TenonRenderVec3 direction;
    TenonRenderVec3 color;
    float intensity;
    float range;
    float inner_cone_degrees;
    float outer_cone_degrees;
    float angular_radius_degrees; /* Directional only; 0 is a point-like sun. */
    uint32_t shadow_flags; /* 0 casts shadows; bit 0 disables shadow casting. */
} TenonRenderLight;

#define TENON_RENDER_LIGHT_SHADOW_DISABLED 1u

#ifdef __cplusplus
}
#endif
