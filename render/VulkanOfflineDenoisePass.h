#pragma once

#include <string>

#include <vulkan/vulkan.h>

#include "render/VulkanOfflineStatus.h"

namespace tenon {
class VulkanContext;
}

namespace tenon::render {

class VulkanOfflineAov;
class VulkanOfflineDenoiser;
class VulkanOfflineTarget;

/** Records the device-resident denoise pass and copies its result to a host
 * visible buffer. The source target is left ready for the next trace. */
VulkanOfflineStatus recordGpuDenoise(
    VulkanContext& context, VulkanOfflineDenoiser& denoiser,
    VulkanOfflineTarget& source, VulkanOfflineTarget& output,
    const VulkanOfflineAov& aov, VkCommandBuffer command, VkExtent2D extent,
    VkBuffer destination, std::string& error);

} // namespace tenon::render
