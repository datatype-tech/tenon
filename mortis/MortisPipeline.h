#pragma once

#include <cstdint>
#include <string>
#include <vector>

#include <vulkan/vulkan.h>

#include "mortis/MortisBuffer.h"
#include "render/VulkanRayTracingFunctions.h"

namespace tenon {
class VulkanContext;
}

namespace tenon::mortis {

class MortisTarget;

struct MortisCamera {
    float origin[3];
    float pad0;
    float lowerLeft[3];
    float pad1;
    float horizontal[3];
    float pad2;
    float vertical[3];
    float pad3;
};

class MortisPipeline {
public:
    bool initialize(VulkanContext& context,
                    VkAccelerationStructureKHR top_level, MortisTarget& target,
                    uint32_t max_ray_recursion, std::string& error);
    void shutdown(VkDevice device) noexcept;
    void updateTarget(VkDevice device, const MortisTarget& target) noexcept;
    void trace(VkCommandBuffer command, VkExtent2D extent) const noexcept;

private:
    bool createDescriptorLayout(VkDevice device, std::string& error);
    bool createPipeline(VulkanContext& context, uint32_t max_ray_recursion,
                        std::string& error);
    bool createShaderBindingTable(VulkanContext& context, std::string& error);
    bool createDescriptorSet(VkDevice device, MortisTarget& target,
                             std::string& error);
    bool updateDescriptor(VkDevice device, const MortisTarget& target) noexcept;

    VkDescriptorSetLayout descriptor_layout_ = VK_NULL_HANDLE;
    VkPipelineLayout pipeline_layout_ = VK_NULL_HANDLE;
    VkPipeline pipeline_ = VK_NULL_HANDLE;
    VkDescriptorPool descriptor_pool_ = VK_NULL_HANDLE;
    VkDescriptorSet descriptor_set_ = VK_NULL_HANDLE;
    VkAccelerationStructureKHR top_level_ = VK_NULL_HANDLE;
    MortisBuffer shader_binding_table_;
    VkStridedDeviceAddressRegionKHR raygen_{};
    VkStridedDeviceAddressRegionKHR miss_{};
    VkStridedDeviceAddressRegionKHR hit_{};
    MortisCamera camera_{};
    RayTracingFunctions functions_{};
};

} // namespace tenon::mortis
