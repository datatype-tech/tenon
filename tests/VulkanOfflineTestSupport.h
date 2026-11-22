#pragma once

#include <tenon/render/RenderCamera.h>
#include <tenon/render/RenderGeometry.h>
#include <tenon/render/RenderImage.h>

#include <cmath>
#include <cstdio>
#include <memory>
#include <vector>

#include "render/VulkanOfflineRenderer.h"
#include "render/VulkanOfflineSceneDesc.h"

#define CHECK(condition)                                                       \
    do {                                                                       \
        if (!(condition)) {                                                    \
            std::fprintf(stderr, "check failed at line %d: %s\n", __LINE__,    \
                         #condition);                                          \
            return 1;                                                          \
        }                                                                      \
    } while (0)

namespace offline_test {

using tenon::render::VulkanOfflineLight;

inline constexpr float kEnv[3] = {0.02f, 0.025f, 0.04f};

inline VulkanOfflineLight directionalLight(TenonRenderVec3 direction,
                                           TenonRenderVec3 radiance,
                                           float angular_radius = 0.0f,
                                           bool casts_shadow = true)
{
    VulkanOfflineLight light{};
    light.type = 1;
    light.direction = direction;
    light.radiance = radiance;
    light.angular_radius = angular_radius;
    light.casts_shadow = casts_shadow;
    return light;
}

struct LibraryDeleter {
    void operator()(TenonRenderGeometryLibrary* library) const
    {
        tenon_render_geometry_library_destroy(library);
    }
};
using Library = std::unique_ptr<TenonRenderGeometryLibrary, LibraryDeleter>;

inline Library createLibrary(uint32_t meshes, uint32_t instances)
{
    TenonRenderGeometryLibraryDesc desc{
        sizeof(TenonRenderGeometryLibraryDesc), meshes, instances};
    return Library(tenon_render_geometry_library_create(&desc));
}

inline uint32_t addPrimitive(TenonRenderGeometryLibrary& library,
                             TenonRenderPrimitive primitive, float size)
{
    uint32_t index = UINT32_MAX;
    if (tenon_render_geometry_library_add_primitive(&library, primitive, size,
                                                    &index) != TENON_OK) {
        return UINT32_MAX;
    }
    return index;
}

inline TenonRenderTransform transform(float x, float y, float z, float sx,
                                      float sy, float sz)
{
    TenonRenderTransform value{};
    value.position = {x, y, z};
    value.scale = {sx, sy, sz};
    value.rotation.w = 1.0f;
    return value;
}

inline uint32_t addInstance(TenonRenderGeometryLibrary& library, uint32_t mesh,
                            const TenonRenderTransform& transform,
                            TenonRenderVec3 color, uint32_t visibility)
{
    TenonRenderInstanceDesc desc{};
    desc.struct_size = sizeof(TenonRenderInstanceDesc);
    desc.transform = transform;
    desc.mesh_index = mesh;
    desc.visibility_mask = visibility;
    desc.base_color = color;
    desc.material_index = UINT32_MAX;
    uint32_t index = UINT32_MAX;
    if (tenon_render_geometry_library_add_instance(&library, &desc, &index) !=
        TENON_OK) {
        return UINT32_MAX;
    }
    return index;
}

inline TenonRenderCameraDesc mainCamera()
{
    TenonRenderCameraDesc camera{};
    camera.struct_size = sizeof(TenonRenderCameraDesc);
    camera.position = {0.0f, 0.8f, 3.0f};
    camera.target = {0.0f, 0.15f, 0.0f};
    camera.up = {0.0f, 1.0f, 0.0f};
    camera.vertical_fov_degrees = 50.0f;
    camera.near_distance = 0.01f;
    camera.far_distance = 100.0f;
    camera.orthographic_height = 2.0f;
    camera.projection = TENON_RENDER_PROJECTION_PERSPECTIVE;
    return camera;
}

inline TenonRenderImageDesc imageDesc(uint32_t width, uint32_t height,
                                      uint32_t samples)
{
    TenonRenderImageDesc image{};
    image.struct_size = sizeof(TenonRenderImageDesc);
    image.extent = {width, height};
    image.output_extent = {0, 0};
    image.format = TENON_RENDER_IMAGE_RGBA32_FLOAT;
    image.samples_per_pixel = samples;
    return image;
}

inline float pixel(const std::vector<float>& pixels, uint32_t width, uint32_t x,
                   uint32_t y, uint32_t channel)
{
    return pixels[(static_cast<size_t>(y) * width + x) * 4u + channel];
}

inline bool near(float value, float expected, float tolerance)
{
    return std::fabs(value - expected) <= tolerance;
}

} // namespace offline_test

int runVulkanOfflineShadowTest(tenon::render::VulkanOfflineRenderer& renderer);
int runVulkanOfflineOrthographicTest(
    tenon::render::VulkanOfflineRenderer& renderer);
