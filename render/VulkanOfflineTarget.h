#pragma once

#include <string>

#include <vulkan/vulkan.h>

#include "render/VulkanOfflineStatus.h"

namespace tenon {
class VulkanContext;
}

namespace tenon::render {

/** RGBA32F storage image that receives ray-traced linear radiance. */
class VulkanOfflineTarget {
public:
    VulkanOfflineStatus ensure(VulkanContext& context, VkExtent2D extent,
                               std::string& error);
    void shutdown(VkDevice device) noexcept;

    VkImage image() const noexcept { return image_; }
    VkImageView view() const noexcept { return view_; }
    VkExtent2D extent() const noexcept { return extent_; }
    VkImageLayout layout() const noexcept { return layout_; }

    void transition(VkCommandBuffer command, VkImageLayout new_layout,
                    VkAccessFlags src_access, VkAccessFlags dst_access,
                    VkPipelineStageFlags src_stage,
                    VkPipelineStageFlags dst_stage) noexcept;
    void copyToBuffer(VkCommandBuffer command, VkBuffer buffer) const noexcept;

private:
    VkImage image_ = VK_NULL_HANDLE;
    VkDeviceMemory memory_ = VK_NULL_HANDLE;
    VkImageView view_ = VK_NULL_HANDLE;
    VkExtent2D extent_{};
    VkImageLayout layout_ = VK_IMAGE_LAYOUT_UNDEFINED;
};

} // namespace tenon::render
