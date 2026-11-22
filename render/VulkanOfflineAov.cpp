#include "render/VulkanOfflineAov.h"

#include "render/VulkanContext.h"

namespace tenon::render {

VulkanOfflineStatus VulkanOfflineAov::ensure(VulkanContext& context,
                                             VkExtent2D extent,
                                             uint32_t flags,
                                             std::string& error)
{
    if (extent.width == 0 || extent.height == 0) {
        error = "invalid AOV extent";
        return VulkanOfflineStatus::InvalidArgument;
    }
    if (extent_.width == extent.width && extent_.height == extent.height &&
        flags_ == flags) {
        return VulkanOfflineStatus::Ok;
    }
    shutdown(context.device());
    const uint64_t pixels = static_cast<uint64_t>(extent.width) *
                            extent.height;
    const bool has_aovs = flags != 0;
    const VkDeviceSize count = has_aovs ? pixels : 1u;
    const VkDeviceSize bytes = count * 4u * sizeof(float);
    for (mortis::MortisBuffer& record : records_) {
        if (!mortis::createHostVisibleBuffer(
                context.physical_device(), context.device(), bytes,
                VK_BUFFER_USAGE_STORAGE_BUFFER_BIT, record, error)) {
            shutdown(context.device());
            return VulkanOfflineStatus::DeviceError;
        }
    }
    extent_ = extent;
    flags_ = flags;
    return VulkanOfflineStatus::Ok;
}

void VulkanOfflineAov::shutdown(VkDevice device) noexcept
{
    for (mortis::MortisBuffer& record : records_) {
        record.destroy(device);
    }
    extent_ = {};
    flags_ = 0;
}

VkBuffer VulkanOfflineAov::buffer(uint32_t index) const noexcept
{
    return index < 3 ? records_[index].buffer : VK_NULL_HANDLE;
}

const float* VulkanOfflineAov::data(uint32_t index) const noexcept
{
    return index < 3 ? static_cast<const float*>(records_[index].mapped)
                     : nullptr;
}

} // namespace tenon::render
