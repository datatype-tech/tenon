#pragma once

#include <string>

#include <vulkan/vulkan.h>

namespace tenon {
class VulkanContext;
class VulkanSwapchain;
}

namespace tenon::mortis {

/**
 * Fullscreen GPU tone-mapping pass. It samples the shared HDR radiance target
 * and writes linear display values into the swapchain render pass, leaving
 * sRGB encoding to the attachment format where available.
 */
class MortisPresentPipeline {
public:
    bool initialize(VulkanContext& context, VulkanSwapchain& swapchain,
                    std::string& error);
    void shutdown(VkDevice device) noexcept;
    bool compatible(const VulkanSwapchain& swapchain) const noexcept;
    void draw(VulkanContext& context, VulkanSwapchain& swapchain,
              VkCommandBuffer command, uint32_t image_index,
              VkImageView radiance, VkExtent2D extent, float exposure_ev,
              std::string& error) const;

private:
    bool createPipeline(VulkanContext& context, VulkanSwapchain& swapchain,
                        std::string& error);
    bool createDescriptors(VkDevice device, std::string& error);

    VkRenderPass render_pass_ = VK_NULL_HANDLE;
    VkFormat format_ = VK_FORMAT_UNDEFINED;
    VkDescriptorSetLayout descriptor_layout_ = VK_NULL_HANDLE;
    VkPipelineLayout pipeline_layout_ = VK_NULL_HANDLE;
    VkPipeline pipeline_ = VK_NULL_HANDLE;
    VkSampler sampler_ = VK_NULL_HANDLE;
    VkDescriptorPool descriptor_pool_ = VK_NULL_HANDLE;
};

} // namespace tenon::mortis
