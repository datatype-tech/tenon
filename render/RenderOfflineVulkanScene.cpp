#include "render/RenderOfflineVulkanScene.h"

#include <vector>

#include "render/RenderCameraLens.h"
#include "render/RenderLighting.h"
#include "render/RenderObjects.h"

namespace tenon::render {
namespace {

VulkanOfflineStatus mapSky(const TenonRenderSky& source,
                           VulkanOfflineFrameScene& out, std::string& error)
{
    if (source.mode == TENON_RENDER_SKY_PHYSICAL) {
        error = "physical sky scattering is not implemented";
        return VulkanOfflineStatus::Unsupported;
    }
    if (!validateSky(&source, error)) {
        return VulkanOfflineStatus::InvalidArgument;
    }
    VulkanOfflineSky& sky = out.sky;
    sky.zenith = source.zenith_color;
    sky.horizon = source.horizon_color;
    sky.ground = source.ground_color;
    sky.sun_direction = source.sun_direction;
    sky.sun_color = source.sun_color;
    sky.sun_intensity = source.sun_intensity;
    sky.sun_angular_radius_degrees = source.sun_angular_radius_degrees;
    sky.horizon_exponent = source.horizon_exponent;
    out.has_sky = true;
    return VulkanOfflineStatus::Ok;
}

VulkanOfflineStatus mapLights(const TenonRenderFrameDesc& frame,
                              VulkanOfflineFrameScene& out, std::string& error)
{
    std::vector<FrameLight> frame_lights;
    if (!prepareLights(frame.lights, frame.light_count, frame_lights, error)) {
        return VulkanOfflineStatus::InvalidArgument;
    }
    out.lights.reserve(frame_lights.size());
    for (const FrameLight& light : frame_lights) {
        VulkanOfflineLight mapped{};
        mapped.type = static_cast<uint32_t>(light.type);
        mapped.position = light.position;
        mapped.direction = light.direction;
        mapped.radiance = multiply(light.color, light.intensity);
        mapped.range = light.range;
        mapped.cos_inner = light.cosInner;
        mapped.cos_outer = light.cosOuter;
        mapped.angular_radius = light.angularRadius;
        mapped.casts_shadow = light.castsShadow;
        out.lights.push_back(mapped);
    }
    return VulkanOfflineStatus::Ok;
}

VulkanOfflineStatus mapMaterials(const TenonRenderFrameDesc& frame,
                                 VulkanOfflineFrameScene& out)
{
    if (frame.materials == nullptr) {
        return VulkanOfflineStatus::Ok;
    }
    const auto& materials = frame.materials->state.materials();
    out.materials.reserve(materials.size());
    for (const Material& material : materials) {
        VulkanOfflineMaterial mapped{};
        mapped.base_color = material.baseColor;
        mapped.emissive = material.emissive;
        mapped.metallic = material.metallic;
        mapped.roughness = material.roughness;
        mapped.ior = material.ior;
        mapped.transmission = material.transmission;
        mapped.surface = material.surface;
        mapped.surface_scale = material.surfaceScale;
        out.materials.push_back(mapped);
    }
    return VulkanOfflineStatus::Ok;
}

} // namespace

VulkanOfflineStatus prepareVulkanOfflineFrameScene(
    const TenonRenderFrameDesc& frame, VulkanOfflineFrameScene& out,
    std::string& error)
{
    out = {};
    if (frame.struct_size != sizeof(TenonRenderFrameDesc) ||
        frame.geometry == nullptr || frame.camera == nullptr ||
        (frame.light_count != 0 && frame.lights == nullptr) ||
        frame.light_count > 65536) {
        error = "invalid Vulkan offline frame descriptor";
        return VulkanOfflineStatus::InvalidArgument;
    }
    CameraLens lens;
    if (!readCameraLens(frame.lens, lens, error)) {
        return VulkanOfflineStatus::InvalidArgument;
    }
    VulkanOfflineStatus status = mapMaterials(frame, out);
    if (status != VulkanOfflineStatus::Ok) {
        return status;
    }
    status = mapLights(frame, out, error);
    if (status != VulkanOfflineStatus::Ok) {
        return status;
    }
    if (frame.sky != nullptr) {
        status = mapSky(*frame.sky, out, error);
        if (status != VulkanOfflineStatus::Ok) {
            return status;
        }
    }
    out.scene.geometry = frame.geometry;
    out.scene.camera = frame.camera;
    out.scene.previous_camera = frame.previous_camera;
    out.scene.materials = out.materials.empty() ? nullptr : out.materials.data();
    out.scene.material_count =
        static_cast<uint32_t>(out.materials.size());
    out.scene.lights = out.lights.empty() ? nullptr : out.lights.data();
    out.scene.light_count = static_cast<uint32_t>(out.lights.size());
    out.scene.sky = out.has_sky ? &out.sky : nullptr;
    out.scene.environment = frame.environment;
    out.scene.random_seed = frame.random_seed;
    out.scene.frame_index = static_cast<uint32_t>(frame.frame_index);
    out.scene.reset_temporal_history = frame.reset_temporal_history;
    out.scene.jitter_x_pixels = frame.jitter_x_pixels;
    out.scene.jitter_y_pixels = frame.jitter_y_pixels;
    out.scene.aperture_radius = lens.apertureRadius;
    out.scene.focus_distance = lens.focusDistance;
    out.scene.lens_exposure_ev = lens.exposureEv;
    return VulkanOfflineStatus::Ok;
}

} // namespace tenon::render
