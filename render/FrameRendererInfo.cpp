#include "render/FrameRenderer.h"

#include <cstring>
#include <type_traits>

#include "core/ErrorState.h"

namespace {

template <typename Handle>
uint64_t handle_to_u64(Handle handle)
{
    if constexpr (std::is_pointer_v<Handle>) {
        return reinterpret_cast<uint64_t>(handle);
    } else {
        return static_cast<uint64_t>(handle);
    }
}

} // namespace

extern "C" TenonResult tenon_renderer_get_info(const TenonRenderer* renderer,
                                               TenonVulkanInfo* out_info)
{
    if (renderer == nullptr || out_info == nullptr ||
        out_info->struct_size != sizeof(TenonVulkanInfo)) {
        tenon::set_last_error("invalid Vulkan info output");
        return TENON_ERROR_INVALID_ARGUMENT;
    }

    const VkPhysicalDeviceProperties& props = renderer->context.properties();
    out_info->api_version = props.apiVersion;
    out_info->driver_version = props.driverVersion;
    out_info->vendor_id = props.vendorID;
    out_info->device_id = props.deviceID;
    out_info->queue_family = renderer->context.queue_family();
    out_info->swapchain_format =
        static_cast<uint32_t>(renderer->swapchain.format());
    out_info->swapchain_color_space =
        static_cast<uint32_t>(renderer->swapchain.color_space());
    out_info->image_count = renderer->swapchain.image_count();
    out_info->width = renderer->swapchain.extent().width;
    out_info->height = renderer->swapchain.extent().height;
    std::strncpy(out_info->device_name, props.deviceName,
                 TENON_DEVICE_NAME_SIZE - 1);
    out_info->device_name[TENON_DEVICE_NAME_SIZE - 1] = '\0';
    return TENON_OK;
}

extern "C" TenonResult tenon_renderer_get_handles(
    const TenonRenderer* renderer, TenonVulkanHandles* out_handles)
{
    if (renderer == nullptr || out_handles == nullptr ||
        out_handles->struct_size != sizeof(TenonVulkanHandles)) {
        tenon::set_last_error("invalid Vulkan handles output");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    out_handles->instance = renderer->context.instance();
    out_handles->physical_device = renderer->context.physical_device();
    out_handles->device = renderer->context.device();
    out_handles->graphics_queue = renderer->context.graphics_queue();
    out_handles->surface = handle_to_u64(renderer->context.surface());
    out_handles->graphics_queue_family = renderer->context.queue_family();
    return TENON_OK;
}
