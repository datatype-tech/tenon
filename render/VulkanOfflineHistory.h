#pragma once

#include <string>

#include <vulkan/vulkan.h>

#include "render/VulkanOfflineStatus.h"

namespace tenon {
class VulkanContext;
}

namespace tenon::render {

/** RGBA32F radiance history: RGB for color and A for primary hit depth. */
class VulkanOfflineHistory {
public:
    VulkanOfflineStatus ensure(VulkanContext& context, VkExtent2D extent,
                               std::string& error);
    void shutdown(VkDevice device) noexcept;

    VkImage image() const noexcept { return image_; }
    VkImageView view() const noexcept { return view_; }
    VkExtent2D extent() const noexcept { return extent_; }
    VkImageLayout layout() const noexcept { return layout_; }
    bool cleared() const noexcept { return cleared_; }

    void clear(VkCommandBuffer command, const VkClearColorValue& color,
               VkAccessFlags src_access,
               VkPipelineStageFlags src_stage) noexcept;
    void transition(VkCommandBuffer command, VkImageLayout new_layout,
                    VkAccessFlags src_access, VkAccessFlags dst_access,
                    VkPipelineStageFlags src_stage,
                    VkPipelineStageFlags dst_stage) noexcept;
    void copyFrom(VkCommandBuffer command, VkImage source,
                  VkExtent2D extent) noexcept;

private:
    VkImage image_ = VK_NULL_HANDLE;
    VkDeviceMemory memory_ = VK_NULL_HANDLE;
    VkImageView view_ = VK_NULL_HANDLE;
    VkExtent2D extent_{};
    VkImageLayout layout_ = VK_IMAGE_LAYOUT_UNDEFINED;
    bool cleared_ = false;
};

} // namespace tenon::render
