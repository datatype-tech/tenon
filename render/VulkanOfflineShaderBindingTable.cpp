#include "render/VulkanOfflinePipeline.h"

#include <cstring>
#include <vector>

#include "render/VulkanContext.h"

namespace tenon::render {

bool VulkanOfflinePipeline::createShaderBindingTable(VulkanContext& context,
                                                    std::string& error)
{
    const VkPhysicalDeviceRayTracingPipelinePropertiesKHR& properties =
        context.rayTracingProperties();
    const uint32_t handle_size = properties.shaderGroupHandleSize;
    const uint32_t handle_alignment =
        properties.shaderGroupHandleAlignment == 0
            ? 1u
            : properties.shaderGroupHandleAlignment;
    const uint32_t base_alignment = properties.shaderGroupBaseAlignment;
    if (handle_size == 0 || base_alignment == 0) {
        error = "device reports invalid ray tracing shader group properties";
        return false;
    }
    const uint32_t record_size = alignOfflineValue(handle_size, handle_alignment);
    const uint32_t raygen_stride = alignOfflineValue(handle_size, base_alignment);
    const uint32_t miss_size = alignOfflineValue(record_size, base_alignment);
    const uint32_t hit_size = alignOfflineValue(record_size, base_alignment);
    const VkDeviceSize buffer_size =
        static_cast<VkDeviceSize>(raygen_stride) + miss_size + hit_size;
    if (!mortis::createHostVisibleBuffer(
            context.physical_device(), context.device(), buffer_size,
            VK_BUFFER_USAGE_SHADER_BINDING_TABLE_BIT_KHR |
                VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT,
            shader_binding_table_, error)) {
        return false;
    }

    std::vector<uint8_t> handles(static_cast<size_t>(handle_size) * 3u);
    if (functions_.getGroupHandles(context.device(), pipeline_, 0, 3,
                                   handles.size(), handles.data()) !=
        VK_SUCCESS) {
        error = "vkGetRayTracingShaderGroupHandlesKHR failed";
        return false;
    }
    auto* data = static_cast<uint8_t*>(shader_binding_table_.mapped);
    std::memcpy(data, handles.data(), handle_size);
    std::memcpy(data + raygen_stride, handles.data() + handle_size,
                handle_size);
    std::memcpy(data + raygen_stride + miss_size,
                handles.data() + static_cast<size_t>(handle_size) * 2u,
                handle_size);

    const VkDeviceAddress address =
        shader_binding_table_.address(context.device());
    raygen_ = {address, raygen_stride, raygen_stride};
    miss_ = {address + raygen_stride, miss_size, record_size};
    hit_ = {address + raygen_stride + miss_size, hit_size, record_size};
    return true;
}

} // namespace tenon::render
