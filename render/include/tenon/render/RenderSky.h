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
 * Physical mode is reserved; it is rejected until its scattering model is
 * implemented. Gradient mode evaluates zenith, horizon and ground bands plus a
 * sun disk. */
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
