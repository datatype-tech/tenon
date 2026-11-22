#pragma once

#include <cstddef>
#include <cstdint>
#include <string>

#include <vulkan/vulkan.h>

namespace tenon {
class VulkanContext;
}

namespace tenon::mortis {

// The radiance target is the "mortise" that receives rays. It is deliberately
// an offscreen storage image: the frame can be copied or blitted, but the
// tracer never depends on a raster framebuffer.
class MortisTarget {
public:
    bool initialize(VulkanContext& context, VkExtent2D extent,
                    std::string& error);
    bool resize(VulkanContext& context, VkExtent2D extent, std::string& error);
    void shutdown(VkDevice device) noexcept;

    VkImage image() const noexcept { return image_; }
    VkImageView view() const noexcept { return view_; }
    VkExtent2D extent() const noexcept { return extent_; }
    VkFormat format() const noexcept { return format_; }
    VkImageLayout layout() const noexcept { return layout_; }
    VkDescriptorImageInfo descriptor() const noexcept;

    void transition(VkCommandBuffer command, VkImageLayout new_layout,
                    VkAccessFlags src_access, VkAccessFlags dst_access,
                    VkPipelineStageFlags src_stage,
                    VkPipelineStageFlags dst_stage) noexcept;

    bool readPixels(VulkanContext& context, void* pixels, size_t pixel_bytes,
                    uint32_t* out_width, uint32_t* out_height,
                    std::string& error);

private:
    bool create(VulkanContext& context, VkExtent2D extent, std::string& error);

    VkImage image_ = VK_NULL_HANDLE;
    VkDeviceMemory memory_ = VK_NULL_HANDLE;
    VkImageView view_ = VK_NULL_HANDLE;
    VkExtent2D extent_{};
    VkFormat format_ = VK_FORMAT_R8G8B8A8_UNORM;
    VkImageLayout layout_ = VK_IMAGE_LAYOUT_UNDEFINED;
};

} // namespace tenon::mortis
