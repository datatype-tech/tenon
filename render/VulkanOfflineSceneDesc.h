#pragma once

#include <cstdint>

#include "tenon/render/RenderCamera.h"
#include "tenon/render/RenderImage.h"
#include "tenon/render/RenderTypes.h"

struct TenonRenderGeometryLibrary;

namespace tenon::render {

/** Cook-Torrance material in the stable offline-backend format. */
struct VulkanOfflineMaterial {
    TenonRenderVec3 base_color{};
    TenonRenderVec3 emissive{};
    float metallic = 0.0f;
    float roughness = 0.65f;
    float ior = 1.5f;
    float transmission = 0.0f;
    uint32_t surface = 0; /* Procedural pattern id. */
    float surface_scale = 1.0f;
};

/** Directional, point or spot light in the stable offline-backend format. */
struct VulkanOfflineLight {
    uint32_t type = 1; /* TenonRenderLightType numeric value. */
    TenonRenderVec3 position{};
    TenonRenderVec3 direction{}; /* Normalized for directional and spot. */
    TenonRenderVec3 radiance{};  /* Color times intensity. */
    float range = 0.0f;
    float cos_inner = 1.0f;
    float cos_outer = -1.0f;
    float angular_radius = 0.0f; /* Directional cone radius in radians. */
    bool casts_shadow = true;
};

/** Procedural sky. Mode 2 is the physical Rayleigh-Mie-ozone sky. */
struct VulkanOfflineSky {
    uint32_t mode = 1;
    TenonRenderVec3 zenith{};
    TenonRenderVec3 horizon{};
    TenonRenderVec3 ground{};
    TenonRenderVec3 sun_direction{}; /* Points from the scene toward the sun. */
    TenonRenderVec3 sun_color{};
    float sun_intensity = 0.0f;
    float sun_angular_radius_degrees = 0.0f;
    float horizon_exponent = 1.0f;
};

/**
 * Geometry, camera, materials, lights and sky for one offline frame. The
 * render-core adapter fills this from TenonRenderFrameDesc so this backend does
 * not depend on the evolving public frame descriptor.
 */
struct VulkanOfflineSceneDesc {
    const TenonRenderGeometryLibrary* geometry = nullptr;
    const TenonRenderCameraDesc* camera = nullptr;
    const TenonRenderCameraDesc* previous_camera = nullptr;
    const VulkanOfflineMaterial* materials = nullptr;
    uint32_t material_count = 0;
    const VulkanOfflineLight* lights = nullptr;
    uint32_t light_count = 0;
    const VulkanOfflineSky* sky = nullptr;
    TenonRenderVec3 environment{}; /* Used when `sky` is null. */
    uint32_t random_seed = 0;
    uint32_t frame_index = 0;
    int reset_temporal_history = 0;
    float jitter_x_pixels = 0.0f;
    float jitter_y_pixels = 0.0f;
    float aperture_radius = 0.0f;
    float focus_distance = 1.0f;
    float lens_exposure_ev = 0.0f;
};

} // namespace tenon::render
