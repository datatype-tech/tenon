#include "tenon/TenonMortis.h"

#include <cstring>
#include <memory>
#include <new>
#include <string>

#include "core/ErrorState.h"
#include "mortis/MortisFrameTracer.h"
#include "mortis/MortisTracer.h"
#include "platform/WindowHost.h"
#include "render/FrameRenderer.h"
#include "render/RenderOfflineVulkanScene.h"
#include "render/RenderObjects.h"
#include "render/VulkanContext.h"

struct TenonMortis {
    TenonRenderer* renderer = nullptr;
    tenon::mortis::MortisTracer tracer;
    std::unique_ptr<tenon::mortis::MortisFrameTracer> frame_tracer;
};

namespace {

bool windowExtent(TenonWindow* window, VkExtent2D& extent)
{
    if (window == nullptr || !window->backend) {
        return false;
    }
    int width = 0;
    int height = 0;
    window->backend->get_size(width, height);
    if (width <= 0 || height <= 0) {
        return false;
    }
    extent = {static_cast<uint32_t>(width), static_cast<uint32_t>(height)};
    return true;
}

} // namespace

extern "C" TenonResult tenon_renderer_mortis_capabilities(
    const TenonRenderer* renderer, TenonMortisCapabilities* out_capabilities)
{
    if (renderer == nullptr || out_capabilities == nullptr ||
        out_capabilities->struct_size != sizeof(TenonMortisCapabilities)) {
        tenon::set_last_error("invalid Mortis capabilities output");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    if (!renderer->context.rayTracingEnabled()) {
        std::memset(out_capabilities, 0, sizeof(TenonMortisCapabilities));
        out_capabilities->struct_size = sizeof(TenonMortisCapabilities);
        return TENON_OK;
    }

    const VkPhysicalDeviceRayTracingPipelinePropertiesKHR& pipeline =
        renderer->context.rayTracingProperties();
    const VkPhysicalDeviceAccelerationStructurePropertiesKHR& acceleration =
        renderer->context.accelerationStructureProperties();
    out_capabilities->ray_tracing_supported = 1;
    out_capabilities->max_ray_recursion_depth = pipeline.maxRayRecursionDepth;
    out_capabilities->shader_group_handle_size = pipeline.shaderGroupHandleSize;
    out_capabilities->shader_group_handle_alignment =
        pipeline.shaderGroupHandleAlignment;
    out_capabilities->shader_group_base_alignment =
        pipeline.shaderGroupBaseAlignment;
    out_capabilities->max_geometry_count = acceleration.maxGeometryCount;
    out_capabilities->max_instance_count = acceleration.maxInstanceCount;
    out_capabilities->max_primitive_count = acceleration.maxPrimitiveCount;
    out_capabilities->max_ray_dispatch_invocation_count =
        pipeline.maxRayDispatchInvocationCount;
    out_capabilities->max_hit_attribute_size = pipeline.maxRayHitAttributeSize;
    return TENON_OK;
}

extern "C" TenonMortis* tenon_mortis_create(TenonRenderer* renderer,
                                        const TenonMortisDesc* desc)
{
    if (renderer == nullptr || desc == nullptr ||
        desc->struct_size != sizeof(TenonMortisDesc)) {
        tenon::set_last_error("invalid Mortis descriptor");
        return nullptr;
    }
    if (renderer->mortis != nullptr) {
        tenon::set_last_error("Mortis is already attached");
        return nullptr;
    }
    if (!renderer->context.rayTracingEnabled()) {
        tenon::set_last_error("device does not have ray tracing enabled");
        return nullptr;
    }
    VkExtent2D extent{};
    if (!windowExtent(renderer->window, extent)) {
        tenon::set_last_error("window has no drawable area");
        return nullptr;
    }

    try {
        TenonMortis* mortis = new (std::nothrow) TenonMortis;
        if (mortis == nullptr) {
            tenon::set_last_error("out of memory");
            return nullptr;
        }
        mortis->renderer = renderer;
        std::string error;
        if (!mortis->tracer.initialize(renderer->context, renderer->swapchain,
                                       desc->max_ray_recursion_depth, error)) {
            tenon::set_last_error(error.c_str());
            delete mortis;
            return nullptr;
        }
        renderer->mortis = mortis;
        return mortis;
    } catch (...) {
        tenon::set_last_error("out of memory");
        return nullptr;
    }
}

extern "C" void tenon_mortis_destroy(TenonMortis* mortis)
{
    if (mortis == nullptr) {
        return;
    }
    TenonRenderer* renderer = mortis->renderer;
    if (renderer != nullptr && renderer->mortis == mortis) {
        renderer->mortis = nullptr;
    }
    const VkDevice device = renderer != nullptr
                                ? renderer->context.device()
                                : VK_NULL_HANDLE;
    if (mortis->frame_tracer) {
        mortis->frame_tracer->shutdown(device);
        mortis->frame_tracer.reset();
    }
    mortis->tracer.shutdown(device);
    delete mortis;
}

extern "C" TenonResult tenon_mortis_trace(TenonMortis* mortis)
{
    if (mortis == nullptr || mortis->renderer == nullptr) {
        tenon::set_last_error("null Mortis");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    VkExtent2D extent{};
    if (!windowExtent(mortis->renderer->window, extent)) {
        return TENON_SKIP_FRAME;
    }
    try {
        std::string error;
        if (!mortis->tracer.trace(mortis->renderer->context,
                                  mortis->renderer->swapchain, extent,
                                  error)) {
            tenon::set_last_error(error.c_str());
            return TENON_ERROR_VULKAN;
        }
        return TENON_OK;
    } catch (const std::bad_alloc&) {
        tenon::set_last_error("out of memory tracing a Mortis frame");
        return TENON_ERROR_OUT_OF_MEMORY;
    } catch (...) {
        tenon::set_last_error("unexpected Mortis trace failure");
        return TENON_ERROR_INTERNAL;
    }
}

extern "C" TenonResult tenon_mortis_read_pixels(TenonMortis* mortis, void* pixels,
                                           size_t pixel_bytes,
                                           uint32_t* out_width,
                                           uint32_t* out_height)
{
    if (mortis == nullptr || mortis->renderer == nullptr ||
        pixels == nullptr || out_width == nullptr || out_height == nullptr) {
        tenon::set_last_error("invalid Mortis pixel readback arguments");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    try {
        std::string error;
        if (mortis->frame_tracer &&
            mortis->frame_tracer->readPixels(mortis->renderer->context, pixels,
                                             pixel_bytes, out_width,
                                             out_height, error)) {
            return TENON_OK;
        }
        if (!mortis->tracer.readPixels(mortis->renderer->context, pixels,
                                       pixel_bytes, out_width, out_height,
                                       error)) {
            tenon::set_last_error(error.c_str());
            return TENON_ERROR_VULKAN;
        }
        return TENON_OK;
    } catch (const std::bad_alloc&) {
        tenon::set_last_error("out of memory reading Mortis pixels");
        return TENON_ERROR_OUT_OF_MEMORY;
    } catch (...) {
        tenon::set_last_error("unexpected Mortis readback failure");
        return TENON_ERROR_INTERNAL;
    }
}

extern "C" TenonResult tenon_mortis_render_frame(
    TenonMortis* mortis, const TenonRenderFrameDesc* frame,
    const TenonRenderImageDesc* image_desc)
{
    if (mortis == nullptr || mortis->renderer == nullptr || frame == nullptr ||
        image_desc == nullptr ||
        image_desc->struct_size != sizeof(TenonRenderImageDesc) ||
        frame->struct_size != sizeof(TenonRenderFrameDesc) ||
        image_desc->format != TENON_RENDER_IMAGE_RGBA8_UNORM ||
        image_desc->aov_flags != 0) {
        tenon::set_last_error("invalid Mortis frame or image descriptor");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    VkExtent2D window_extent{};
    if (!windowExtent(mortis->renderer->window, window_extent)) {
        return TENON_SKIP_FRAME;
    }
    if (window_extent.width != mortis->renderer->swapchain.extent().width ||
        window_extent.height != mortis->renderer->swapchain.extent().height) {
        if (tenon_renderer_recreate_swapchain(mortis->renderer) != TENON_OK) {
            return TENON_ERROR_VULKAN;
        }
    }
    TenonRenderImageDesc image = *image_desc;
    if (image.extent.width == 0 && image.extent.height == 0) {
        image.extent = {window_extent.width, window_extent.height};
    }
    if (image.output_extent.width == 0 && image.output_extent.height == 0) {
        image.output_extent = {window_extent.width, window_extent.height};
    }
    if (image.extent.width == 0 || image.extent.height == 0 ||
        image.output_extent.width != window_extent.width ||
        image.output_extent.height != window_extent.height ||
        image.samples_per_pixel == 0 || image.samples_per_pixel > 4096) {
        tenon::set_last_error("Mortis frame extent must match the window");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    try {
        tenon::render::VulkanOfflineFrameScene prepared;
        std::string error;
        const tenon::render::VulkanOfflineStatus prepared_status =
            tenon::render::prepareVulkanOfflineFrameScene(*frame, prepared,
                                                          error);
        if (prepared_status != tenon::render::VulkanOfflineStatus::Ok) {
            tenon::set_last_error(error.c_str());
            return prepared_status ==
                           tenon::render::VulkanOfflineStatus::Unsupported
                       ? TENON_ERROR_UNSUPPORTED
                       : TENON_ERROR_INVALID_ARGUMENT;
        }
        if (!mortis->frame_tracer) {
            mortis->frame_tracer =
                std::make_unique<tenon::mortis::MortisFrameTracer>();
            if (!mortis->frame_tracer->initialize(
                    mortis->renderer->context, mortis->renderer->swapchain,
                    error)) {
                mortis->frame_tracer.reset();
                tenon::set_last_error(error.c_str());
                return TENON_ERROR_VULKAN;
            }
        }
        if (!mortis->frame_tracer->render(
                mortis->renderer->context, mortis->renderer->swapchain,
                prepared.scene, image, frame->exposure_ev, error)) {
            tenon::set_last_error(error.c_str());
            return TENON_ERROR_VULKAN;
        }
        return TENON_OK;
    } catch (const std::bad_alloc&) {
        tenon::set_last_error("out of memory rendering a Mortis frame");
        return TENON_ERROR_OUT_OF_MEMORY;
    } catch (const std::exception& exception) {
        tenon::set_last_error(exception.what());
        return TENON_ERROR_INTERNAL;
    } catch (...) {
        tenon::set_last_error("unexpected Mortis frame failure");
        return TENON_ERROR_INTERNAL;
    }
}
