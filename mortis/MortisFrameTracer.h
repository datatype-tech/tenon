#pragma once

#include <cstdint>
#include <string>

#include <vulkan/vulkan.h>

#include "mortis/MortisBuffer.h"
#include "mortis/MortisPresentPipeline.h"
#include "render/VulkanOfflineAov.h"
#include "render/VulkanOfflineHistory.h"
#include "render/VulkanOfflinePipeline.h"
#include "render/VulkanOfflineScene.h"
#include "render/VulkanOfflineSceneDesc.h"
#include "render/VulkanOfflineStatus.h"
#include "render/VulkanOfflineTarget.h"

namespace tenon {
class VulkanContext;
class VulkanSwapchain;
}

namespace tenon::mortis {

/**
 * Windowed presentation of the shared offline GPU scene/pipeline. It owns no
 * scene model and uses exactly the same shader, material and light path as the
 * offline renderer. Presentation tone-maps on the GPU; host pixels are copied
 * only when the caller explicitly asks for them.
 */
class MortisFrameTracer {
public:
    bool initialize(VulkanContext& context, VulkanSwapchain& swapchain,
                    std::string& error);
    void shutdown(VkDevice device) noexcept;

    bool render(VulkanContext& context, VulkanSwapchain& swapchain,
                const render::VulkanOfflineSceneDesc& scene,
                const TenonRenderImageDesc& image,
                float exposure_ev, std::string& error);
    bool readPixels(VulkanContext& context, void* pixels, size_t pixel_bytes,
                    uint32_t* out_width, uint32_t* out_height,
                    std::string& error);

private:
    bool ensureReadback(VulkanContext& context, VkExtent2D internal_extent,
                        std::string& error);
    bool trace(VulkanContext& context, const TenonRenderImageDesc& image,
               std::string& error);
    bool present(VulkanContext& context, VulkanSwapchain& swapchain,
                 VkExtent2D output_extent, float exposure_ev,
                 std::string& error);
    bool copyHdrToHost(VulkanContext& context, std::string& error);

    render::VulkanOfflineScene scene_;
    render::VulkanOfflineTarget target_;
    render::VulkanOfflineAov aov_;
    render::VulkanOfflineHistory history_;
    render::VulkanOfflinePipeline pipeline_;
    MortisPresentPipeline present_pipeline_;
    MortisBuffer hdr_readback_;
    VkCommandPool command_pool_ = VK_NULL_HANDLE;
    VkCommandBuffer command_buffer_ = VK_NULL_HANDLE;
    VkSemaphore image_available_ = VK_NULL_HANDLE;
    VkSemaphore render_finished_ = VK_NULL_HANDLE;
    VkExtent2D internal_extent_{};
    VkExtent2D output_extent_{};
    float exposure_ev_ = 0.0f;
    bool has_frame_ = false;
};

} // namespace tenon::mortis
