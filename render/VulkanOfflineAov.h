#pragma once

#include <cstdint>
#include <string>

#include <vulkan/vulkan.h>

#include "mortis/MortisBuffer.h"
#include "render/VulkanOfflineStatus.h"

namespace tenon {
class VulkanContext;
}

namespace tenon::render {

/** Three RGBA32F storage records per internal pixel for G-buffer outputs. */
class VulkanOfflineAov {
public:
    VulkanOfflineStatus ensure(VulkanContext& context, VkExtent2D extent,
                               uint32_t flags, std::string& error);
    void shutdown(VkDevice device) noexcept;

    VkBuffer buffer(uint32_t index) const noexcept;
    const float* data(uint32_t index) const noexcept;
    VkExtent2D extent() const noexcept { return extent_; }
    uint32_t flags() const noexcept { return flags_; }

private:
    mortis::MortisBuffer records_[3];
    VkExtent2D extent_{};
    uint32_t flags_ = 0;
};

} // namespace tenon::render
