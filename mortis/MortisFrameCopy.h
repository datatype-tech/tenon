#pragma once

#include <vulkan/vulkan.h>

namespace tenon {
class VulkanSwapchain;
}

namespace tenon::mortis {

class MortisTarget;

void transitionSwapchain(VkCommandBuffer command, VkImage image,
                         VkImageLayout old_layout,
                         VkImageLayout new_layout, VkAccessFlags src_access,
                         VkAccessFlags dst_access,
                         VkPipelineStageFlags src_stage,
                         VkPipelineStageFlags dst_stage);

void copyRadiance(VkCommandBuffer command, const MortisTarget& target,
                  VulkanSwapchain& swapchain, uint32_t image_index);

} // namespace tenon::mortis
