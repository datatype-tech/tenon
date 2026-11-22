#pragma once

#include <cstdint>
#include <string>
#include <vector>

#include <vulkan/vulkan.h>

namespace tenon {

class VulkanContext;

// Owns the swapchain, its image views, the clear render pass and framebuffers.
// Recreate only after the device is idle.
class VulkanSwapchain {
public:
    bool initialize(VulkanContext& context, uint32_t width, uint32_t height,
                    bool vsync, std::string& error);
    bool recreate(VulkanContext& context, uint32_t width, uint32_t height,
                  bool vsync, std::string& error);
    void shutdown(VkDevice device) noexcept;

    VkSwapchainKHR handle() const noexcept { return swapchain_; }
    VkFormat format() const noexcept { return format_; }
    VkColorSpaceKHR color_space() const noexcept { return color_space_; }
    VkExtent2D extent() const noexcept { return extent_; }
    uint32_t image_count() const noexcept
    {
        return static_cast<uint32_t>(images_.size());
    }
    uint32_t generation() const noexcept { return generation_; }
    VkRenderPass render_pass() const noexcept { return render_pass_; }
    VkImage image(uint32_t index) const noexcept;
    VkFramebuffer framebuffer(uint32_t index) const noexcept;

private:
    bool create_swapchain(VulkanContext& context, uint32_t width,
                          uint32_t height, bool vsync, std::string& error);
    bool create_image_views(VkDevice device, std::string& error);
    bool create_render_pass(VkDevice device, std::string& error);
    bool create_framebuffers(VkDevice device, std::string& error);

    VkSwapchainKHR swapchain_ = VK_NULL_HANDLE;
    VkFormat format_ = VK_FORMAT_UNDEFINED;
    VkColorSpaceKHR color_space_ = VK_COLOR_SPACE_SRGB_NONLINEAR_KHR;
    VkExtent2D extent_{};
    uint32_t generation_ = 0;
    std::vector<VkImage> images_;
    std::vector<VkImageView> image_views_;
    VkRenderPass render_pass_ = VK_NULL_HANDLE;
    std::vector<VkFramebuffer> framebuffers_;
};

} // namespace tenon
