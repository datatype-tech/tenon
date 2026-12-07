#pragma once

#include "tenon/render/RenderTypes.h"

#ifdef __cplusplus
extern "C" {
#endif

typedef enum TenonRenderSkyMode {
    TENON_RENDER_SKY_GRADIENT = 1,
    TENON_RENDER_SKY_PHYSICAL = 2
} TenonRenderSkyMode;

/* Procedural sky. `sun_direction` points from the scene toward the sun.
 * Gradient mode blends zenith, horizon and ground and adds one sun disk.
 * Physical mode is single-scattering Rayleigh, Mie and ozone. Its solar
 * disk is the transmitted sun and replaces that gradient disk. */
typedef struct TenonRenderSky {
    uint32_t struct_size;
    TenonRenderSkyMode mode;
    TenonRenderVec3 zenith_color;
    TenonRenderVec3 horizon_color;
    TenonRenderVec3 ground_color;
    TenonRenderVec3 sun_direction;
    TenonRenderVec3 sun_color;
    float sun_intensity;
    float sun_angular_radius_degrees;
    float horizon_exponent;
} TenonRenderSky;

#ifdef __cplusplus
}
#endif
