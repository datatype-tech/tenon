#pragma once

#include <string>

#include <vulkan/vulkan.h>

#include "mortis/MortisBuffer.h"
#include "render/VulkanOfflineGpuLayout.h"
#include "render/VulkanOfflineStatus.h"
#include "render/VulkanRayTracingFunctions.h"

namespace tenon {
class VulkanContext;
}

namespace tenon::render {

class VulkanOfflineAov;
class VulkanOfflineHistory;
class VulkanOfflineScene;
class VulkanOfflineTarget;

/** Ray generation, miss and closest-hit pipeline with its shader binding table. */
class VulkanOfflinePipeline {
  public:
    VulkanOfflineStatus initialize(VulkanContext& context, std::string& error);
    void shutdown(VkDevice device) noexcept;

    VulkanOfflineStatus update(VulkanContext& context, const VulkanOfflineScene& scene,
                               const VulkanOfflineTarget& target,
                               const VulkanOfflineAov& aov,
                               const VulkanOfflineHistory& history, std::string& error);
    void trace(VkCommandBuffer command, VkExtent2D extent,
               const VulkanOfflinePushConstants& camera) const noexcept;

  private:
    bool createDescriptorLayout(VkDevice device, std::string& error);
    bool createPipeline(VulkanContext& context, std::string& error);
    bool createShaderBindingTable(VulkanContext& context, std::string& error);

    RayTracingFunctions functions_{};
    VkDescriptorSetLayout descriptor_layout_ = VK_NULL_HANDLE;
    VkPipelineLayout pipeline_layout_ = VK_NULL_HANDLE;
    VkPipeline pipeline_ = VK_NULL_HANDLE;
    VkDescriptorPool descriptor_pool_ = VK_NULL_HANDLE;
    VkDescriptorSet descriptor_set_ = VK_NULL_HANDLE;
    uint64_t bound_generation_ = 0;
    VkImageView bound_target_ = VK_NULL_HANDLE;
    VkImageView bound_history_ = VK_NULL_HANDLE;
    VkBuffer bound_aov_[3] = {};
    mortis::MortisBuffer shader_binding_table_;
    VkStridedDeviceAddressRegionKHR raygen_{};
    VkStridedDeviceAddressRegionKHR miss_{};
    VkStridedDeviceAddressRegionKHR hit_{};
};

} // namespace tenon::render
