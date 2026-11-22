#pragma once

#include <cstdint>
#include <string>
#include <vector>

#include <vulkan/vulkan.h>

namespace tenon {

class VulkanContext;
class VulkanSwapchain;

// Owns per-frame command buffers and synchronization. One frame records a
// clear-only render pass; later renderers can record into the same command
// buffer between begin() and end().
class VulkanFrame {
public:
    bool initialize(VulkanContext& context, uint32_t image_count,
                    std::string& error);
    void shutdown(VkDevice device) noexcept;

    VkResult begin(VulkanContext& context, VulkanSwapchain& swapchain,
                   const float clear_color[4], uint32_t* image_index,
                   std::string& error);
    bool end(VulkanContext& context, VulkanSwapchain& swapchain,
             uint32_t image_index, VkResult* present_result,
             std::string& error);

private:
    VkCommandPool command_pool_ = VK_NULL_HANDLE;
    std::vector<VkCommandBuffer> command_buffers_;
    std::vector<VkSemaphore> image_available_;
    std::vector<VkSemaphore> render_finished_;
    std::vector<VkFence> in_flight_;
    uint32_t current_frame_ = 0;
};

} // namespace tenon
