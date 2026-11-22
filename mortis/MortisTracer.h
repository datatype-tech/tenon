#pragma once

#include <cstddef>
#include <cstdint>
#include <string>

#include <vulkan/vulkan.h>

#include "mortis/MortisPipeline.h"
#include "mortis/MortisScene.h"
#include "mortis/MortisTarget.h"

namespace tenon {
class VulkanContext;
class VulkanSwapchain;
}

namespace tenon::mortis {

// Tenon Mortis frame driver. It borrows the renderer device and swapchain; it
// owns the acceleration structures, RT pipeline, SBT and radiance target.
class MortisTracer {
public:
    bool initialize(VulkanContext& context, VulkanSwapchain& swapchain,
                    uint32_t max_ray_recursion, std::string& error);
    void shutdown(VkDevice device) noexcept;

    bool trace(VulkanContext& context, VulkanSwapchain& swapchain,
               VkExtent2D desired_extent, std::string& error);
    bool readPixels(VulkanContext& context, void* pixels, size_t pixel_bytes,
                    uint32_t* out_width, uint32_t* out_height,
                    std::string& error);

private:
    bool createFrameObjects(VulkanContext& context, std::string& error);
    bool recreateAll(VulkanContext& context, VulkanSwapchain& swapchain,
                     VkExtent2D desired_extent, std::string& error);

    MortisScene scene_;
    MortisTarget target_;
    MortisPipeline pipeline_;
    VkCommandPool command_pool_ = VK_NULL_HANDLE;
    VkCommandBuffer command_buffer_ = VK_NULL_HANDLE;
    VkSemaphore image_available_ = VK_NULL_HANDLE;
    VkSemaphore render_finished_ = VK_NULL_HANDLE;
    VkFence fence_ = VK_NULL_HANDLE;
};

} // namespace tenon::mortis
