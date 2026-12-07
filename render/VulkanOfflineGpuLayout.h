#pragma once

#include <cstddef>
#include <cstdint>

namespace tenon::render {

/** Mirrors the std430 Instance struct in VulkanOfflineShaderLayout.h. */
struct VulkanOfflineGpuInstance {
    float base_color[4];
    float transform[3][4];  /* Row-major object-to-world matrix. */
    float inverse_scale[4]; /* Per-axis 1/scale for inverse-transpose normals. */
    uint32_t mesh_index;
    uint32_t material_index; /* UINT32_MAX selects the fallback material. */
    uint32_t pad[2];
};
static_assert(sizeof(VulkanOfflineGpuInstance) == 96, "instance padding");
static_assert(offsetof(VulkanOfflineGpuInstance, transform) == 16,
              "instance transform offset");
static_assert(offsetof(VulkanOfflineGpuInstance, inverse_scale) == 64,
              "instance inverse scale offset");
static_assert(offsetof(VulkanOfflineGpuInstance, mesh_index) == 80,
              "instance mesh offset");
static_assert(offsetof(VulkanOfflineGpuInstance, material_index) == 84,
              "instance material offset");

/** Mirrors the std430 Mesh struct in VulkanOfflineShaderLayout.h. */
struct VulkanOfflineGpuMesh {
    uint32_t index_offset;
    uint32_t vertex_offset;
    uint32_t primitive_count;
    uint32_t pad;
};
static_assert(sizeof(VulkanOfflineGpuMesh) == 16, "mesh padding");

/** Mirrors the std430 Material struct in VulkanOfflineShaderLayout.h. */
struct VulkanOfflineGpuMaterial {
    float base_color[4];
    float emissive[4];
    float params[4]; /* metallic, roughness, ior, transmission. */
    float detail[4]; /* surface pattern, world scale, pad, pad. */
};
static_assert(sizeof(VulkanOfflineGpuMaterial) == 64, "material padding");

/** Mirrors the std430 Light struct in VulkanOfflineShaderLayout.h. */
struct VulkanOfflineGpuLight {
    float position[4];  /* xyz, range. */
    float direction[4]; /* xyz, light type. */
    float radiance[4];  /* color times intensity. */
    float params[4];    /* cos inner, cos outer, casts shadow, angular radius. */
};
static_assert(sizeof(VulkanOfflineGpuLight) == 64, "light padding");

/** Mirrors the std430 Sky struct in VulkanOfflineShaderLayout.h. */
struct VulkanOfflineGpuSky {
    float zenith[4];
    float horizon[4];
    float ground[4];
    float sun_direction[4]; /* xyz, mode: 1 gradient, 2 physical. */
    float sun_color[4];     /* rgb, sun intensity. */
    float params[4];        /* cos sun radius, horizon exponent, sun radius, pad. */
};
static_assert(sizeof(VulkanOfflineGpuSky) == 96, "sky padding");

/** Previous and current view-projection rows for screen-space motion. */
struct VulkanOfflineGpuCameraHistory {
    float current_view_projection[16];
    float previous_view_projection[16];
    uint32_t has_previous = 0;
    uint32_t pad[3]{};
};
static_assert(sizeof(VulkanOfflineGpuCameraHistory) == 144, "camera history padding");

/** Flag bit selecting an orthographic primary camera. */
inline constexpr uint32_t kVulkanOfflineFlagOrthographic = 1u;

/** Push constants shared by the ray generation shader. */
struct VulkanOfflinePushConstants {
    float origin[3];
    float near_distance;
    float top_left[3];
    float far_distance;
    float horizontal[3];
    uint32_t sample_count;
    float vertical[3];
    uint32_t flags;
    float environment[3];
    uint32_t random_seed;
    uint32_t light_count;
    uint32_t pad[3];
    float jitter[2];
    float aperture_radius; /* 0 keeps the pinhole primary ray. */
    float focus_distance;
    float exposure_ev; /* 0 leaves linear radiance unscaled. */
};
static_assert(sizeof(VulkanOfflinePushConstants) == 116, "push constant size");
static_assert(offsetof(VulkanOfflinePushConstants, top_left) == 16,
              "camera top-left offset");
static_assert(offsetof(VulkanOfflinePushConstants, horizontal) == 32,
              "camera horizontal offset");
static_assert(offsetof(VulkanOfflinePushConstants, vertical) == 48,
              "camera vertical offset");
static_assert(offsetof(VulkanOfflinePushConstants, environment) == 64,
              "camera environment offset");
static_assert(offsetof(VulkanOfflinePushConstants, light_count) == 80,
              "camera light count offset");
static_assert(offsetof(VulkanOfflinePushConstants, jitter) == 96,
              "camera jitter offset");
static_assert(offsetof(VulkanOfflinePushConstants, aperture_radius) == 104,
              "camera aperture offset");
static_assert(offsetof(VulkanOfflinePushConstants, focus_distance) == 108,
              "camera focus offset");
static_assert(offsetof(VulkanOfflinePushConstants, exposure_ev) == 112,
              "camera exposure offset");

/** Padding helper shared by the host-side scene builders. */
inline uint32_t alignOfflineValue(uint32_t value, uint32_t alignment) noexcept {
    return (value + alignment - 1u) / alignment * alignment;
}

} // namespace tenon::render
