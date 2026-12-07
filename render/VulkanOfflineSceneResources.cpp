#include "render/VulkanOfflineScene.h"

#include <algorithm>
#include <cmath>

#include "render/RenderMath.h"

namespace tenon::render {
namespace {

constexpr uint32_t kMaxLights = 65536;
constexpr uint32_t kMaxMaterials = 65536;
constexpr float kDegreesToRadians = 0.01745329252f;

bool finiteScalar(float value)
{
    return std::isfinite(value);
}

bool finiteVec3(TenonRenderVec3 value)
{
    return finiteScalar(value.x) && finiteScalar(value.y) &&
           finiteScalar(value.z);
}

bool validColor(TenonRenderVec3 color, float maximum)
{
    return finiteVec3(color) && color.x >= 0.0f && color.y >= 0.0f &&
           color.z >= 0.0f && color.x <= maximum && color.y <= maximum &&
           color.z <= maximum;
}

bool validUnit(float value)
{
    return finiteScalar(value) && value >= 0.0f && value <= 1.0f;
}

} // namespace

VulkanOfflineStatus VulkanOfflineScene::prepareResources(
    const VulkanOfflineSceneDesc& desc, std::string& error)
{
    material_count_ = 0;
    cpu_materials_.clear();
    cpu_lights_.clear();
    cpu_sky_ = {};

    if (desc.material_count != 0 && desc.materials == nullptr) {
        error = "offline scene material array is null";
        return VulkanOfflineStatus::InvalidArgument;
    }
    if (desc.material_count > kMaxMaterials) {
        error = "offline scene has too many materials";
        return VulkanOfflineStatus::InvalidArgument;
    }
    for (uint32_t index = 0; index < desc.material_count; ++index) {
        const VulkanOfflineMaterial& material = desc.materials[index];
        if (!validColor(material.base_color, 1.0f) ||
            !validColor(material.emissive, 1.0e6f) ||
            !validUnit(material.metallic) || !validUnit(material.roughness) ||
            !validUnit(material.transmission) ||
            !finiteScalar(material.ior) || material.ior < 1.0f ||
            material.ior > 4.0f) {
            error = "invalid offline PBR material";
            return VulkanOfflineStatus::InvalidArgument;
        }
        VulkanOfflineGpuMaterial gpu{};
        gpu.base_color[0] = material.base_color.x;
        gpu.base_color[1] = material.base_color.y;
        gpu.base_color[2] = material.base_color.z;
        gpu.base_color[3] = 1.0f;
        gpu.emissive[0] = material.emissive.x;
        gpu.emissive[1] = material.emissive.y;
        gpu.emissive[2] = material.emissive.z;
        gpu.params[0] = material.metallic;
        gpu.params[1] = std::max(material.roughness, 0.02f);
        gpu.params[2] = material.ior;
        gpu.params[3] = material.transmission;
        gpu.detail[0] = static_cast<float>(material.surface);
        gpu.detail[1] = material.surface != 0 ? material.surface_scale : 0.0f;
        cpu_materials_.push_back(gpu);
    }
    material_count_ = static_cast<uint32_t>(cpu_materials_.size());
    if (cpu_materials_.empty()) {
        VulkanOfflineGpuMaterial fallback{};
        fallback.base_color[0] = 0.8f;
        fallback.base_color[1] = 0.8f;
        fallback.base_color[2] = 0.8f;
        fallback.base_color[3] = 1.0f;
        fallback.params[1] = 0.65f;
        fallback.params[2] = 1.5f;
        cpu_materials_.push_back(fallback);
    }

    if (desc.light_count != 0 && desc.lights == nullptr) {
        error = "offline scene light array is null";
        return VulkanOfflineStatus::InvalidArgument;
    }
    if (desc.light_count > kMaxLights) {
        error = "offline scene has too many lights";
        return VulkanOfflineStatus::InvalidArgument;
    }
    cpu_lights_.reserve(desc.light_count);
    for (uint32_t index = 0; index < desc.light_count; ++index) {
        const VulkanOfflineLight& light = desc.lights[index];
        if (!finiteVec3(light.radiance) || light.radiance.x < 0.0f ||
            light.radiance.y < 0.0f || light.radiance.z < 0.0f ||
            !finiteScalar(light.range) || light.range < 0.0f ||
            !finiteScalar(light.angular_radius) ||
            light.angular_radius < 0.0f ||
            light.angular_radius > 10.0f * kDegreesToRadians) {
            error = "invalid offline light intensity or range";
            return VulkanOfflineStatus::InvalidArgument;
        }
        VulkanOfflineGpuLight gpu{};
        gpu.position[0] = light.position.x;
        gpu.position[1] = light.position.y;
        gpu.position[2] = light.position.z;
        gpu.position[3] = light.range;
        gpu.direction[0] = light.direction.x;
        gpu.direction[1] = light.direction.y;
        gpu.direction[2] = light.direction.z;
        gpu.direction[3] = static_cast<float>(light.type);
        gpu.radiance[0] = light.radiance.x;
        gpu.radiance[1] = light.radiance.y;
        gpu.radiance[2] = light.radiance.z;
        gpu.params[0] = light.cos_inner;
        gpu.params[1] = light.cos_outer;
        gpu.params[2] = light.casts_shadow ? 1.0f : 0.0f;
        gpu.params[3] = light.angular_radius;
        if (light.type == 1) {
            const float length_squared = light.direction.x * light.direction.x +
                                         light.direction.y * light.direction.y +
                                         light.direction.z * light.direction.z;
            if (!finiteVec3(light.direction) || length_squared < 1.0e-10f) {
                error = "directional light needs a direction";
                return VulkanOfflineStatus::InvalidArgument;
            }
        } else if (light.type == 2) {
            if (!finiteVec3(light.position)) {
                error = "point light needs a finite position";
                return VulkanOfflineStatus::InvalidArgument;
            }
        } else if (light.type == 3) {
            const float length_squared = light.direction.x * light.direction.x +
                                         light.direction.y * light.direction.y +
                                         light.direction.z * light.direction.z;
            if (!finiteVec3(light.position) || !finiteVec3(light.direction) ||
                length_squared < 1.0e-10f ||
                !finiteScalar(light.cos_inner) ||
                !finiteScalar(light.cos_outer) ||
                light.cos_inner < -1.0f || light.cos_inner > 1.0f ||
                light.cos_outer < -1.0f || light.cos_outer > 1.0f ||
                light.cos_outer >= light.cos_inner) {
                error = "invalid spot light position, direction or cone";
                return VulkanOfflineStatus::InvalidArgument;
            }
        } else {
            error = "unsupported offline light type";
            return VulkanOfflineStatus::Unsupported;
        }
        cpu_lights_.push_back(gpu);
    }

    if (desc.sky != nullptr) {
        const VulkanOfflineSky& sky = *desc.sky;
        if (!validColor(sky.zenith, 1.0e6f) ||
            !validColor(sky.horizon, 1.0e6f) ||
            !validColor(sky.ground, 1.0e6f) ||
            !finiteVec3(sky.sun_direction) || !validColor(sky.sun_color, 1.0e6f) ||
            !finiteScalar(sky.sun_intensity) || sky.sun_intensity < 0.0f ||
            !finiteScalar(sky.sun_angular_radius_degrees) ||
            sky.sun_angular_radius_degrees <= 0.0f ||
            sky.sun_angular_radius_degrees > 10.0f ||
            !finiteScalar(sky.horizon_exponent) ||
            sky.horizon_exponent <= 0.0f ||
            dot(sky.sun_direction, sky.sun_direction) < 1.0e-10f) {
            error = "invalid offline gradient sky";
            return VulkanOfflineStatus::InvalidArgument;
        }
        const TenonRenderVec3 sun = normalize(sky.sun_direction);
        cpu_sky_.zenith[0] = sky.zenith.x;
        cpu_sky_.zenith[1] = sky.zenith.y;
        cpu_sky_.zenith[2] = sky.zenith.z;
        cpu_sky_.horizon[0] = sky.horizon.x;
        cpu_sky_.horizon[1] = sky.horizon.y;
        cpu_sky_.horizon[2] = sky.horizon.z;
        cpu_sky_.ground[0] = sky.ground.x;
        cpu_sky_.ground[1] = sky.ground.y;
        cpu_sky_.ground[2] = sky.ground.z;
        cpu_sky_.sun_direction[0] = sun.x;
        cpu_sky_.sun_direction[1] = sun.y;
        cpu_sky_.sun_direction[2] = sun.z;
        cpu_sky_.sun_direction[3] =
            sky.mode == 2u ? 2.0f : 1.0f;
        cpu_sky_.sun_color[0] = sky.sun_color.x;
        cpu_sky_.sun_color[1] = sky.sun_color.y;
        cpu_sky_.sun_color[2] = sky.sun_color.z;
        cpu_sky_.sun_color[3] = sky.sun_intensity;
        cpu_sky_.params[0] = std::cos(sky.sun_angular_radius_degrees *
                                      kDegreesToRadians);
        cpu_sky_.params[1] = sky.horizon_exponent;
        cpu_sky_.params[2] = sky.sun_angular_radius_degrees * kDegreesToRadians;
        cpu_sky_.params[3] = 1.0f;
    }
    return VulkanOfflineStatus::Ok;
}

} // namespace tenon::render
