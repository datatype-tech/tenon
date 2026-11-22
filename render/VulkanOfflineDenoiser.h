#pragma once

#include <string>

#include <vulkan/vulkan.h>

#include "render/VulkanOfflineStatus.h"

namespace tenon {
class VulkanContext;
}

namespace tenon::render {

/**
 * Device-resident joint bilateral filter. It reads the ray-traced HDR target
 * and the depth/normal/albedo AOVs, then writes a denoised RGBA32F image
 * without a host round trip.
 */
class VulkanOfflineDenoiser {
public:
    VulkanOfflineStatus initialize(VulkanContext& context, std::string& error);
    void shutdown(VkDevice device) noexcept;
    bool ready() const noexcept { return pipeline_ != VK_NULL_HANDLE; }

    VulkanOfflineStatus record(VulkanContext& context,
                               VkCommandBuffer command, VkExtent2D extent,
                               VkImageView radiance, VkBuffer aov0,
                               VkBuffer aov1, VkBuffer aov2,
                               VkImageView output, std::string& error);

private:
    bool createDescriptors(VkDevice device, std::string& error);
    bool createPipeline(VulkanContext& context, std::string& error);

    VkDescriptorSetLayout descriptor_layout_ = VK_NULL_HANDLE;
    VkPipelineLayout pipeline_layout_ = VK_NULL_HANDLE;
    VkPipeline pipeline_ = VK_NULL_HANDLE;
    VkDescriptorPool descriptor_pool_ = VK_NULL_HANDLE;
    VkDescriptorSet descriptor_set_ = VK_NULL_HANDLE;
};

} // namespace tenon::render
