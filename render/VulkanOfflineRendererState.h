#pragma once

#include <string>
#include <vector>

#include <vulkan/vulkan.h>

#include "mortis/MortisBuffer.h"
#include "render/VulkanContext.h"
#include "render/VulkanOfflineGpuLayout.h"
#include "render/VulkanOfflineAov.h"
#include "render/VulkanOfflineDenoiser.h"
#include "render/VulkanOfflineHistory.h"
#include "render/VulkanOfflinePipeline.h"
#include "render/VulkanOfflineRenderer.h"
#include "render/VulkanOfflineScene.h"
#include "render/VulkanOfflineTarget.h"

namespace tenon::render {

/** Internal per-renderer state shared by the renderer and frame-recording code. */
struct VulkanOfflineRenderer::Impl {
    VulkanContext context;
    VulkanOfflineScene scene;
    VulkanOfflineTarget target;
    VulkanOfflineTarget denoise_target;
    VulkanOfflineAov aov;
    VulkanOfflineHistory history;
    VulkanOfflinePipeline pipeline;
    VulkanOfflineDenoiser denoiser;
    mortis::MortisBuffer readback;
    VkCommandPool command_pool = VK_NULL_HANDLE;
    VkCommandBuffer command_buffer = VK_NULL_HANDLE;
    std::string device_name;
    uint32_t feature_flags = 0;
    bool initialized = false;

    VulkanOfflineStatus render(const VulkanOfflineSceneDesc& scene_desc,
                               const TenonRenderImageDesc& image,
                               std::vector<float>& radiance, FrameAovs* aovs,
                               std::string& error, bool denoise = false);
    void shutdown() noexcept;

private:
    VulkanOfflineStatus ensureReadback(const TenonRenderImageDesc& image,
                                       std::string& error);
};

} // namespace tenon::render
