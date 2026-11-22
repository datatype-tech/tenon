#include "render/VulkanOfflineTarget.h"

#include <cstdint>

#include "mortis/MortisBuffer.h"
#include "render/VulkanContext.h"

namespace tenon::render {

VulkanOfflineStatus VulkanOfflineTarget::ensure(VulkanContext& context,
                                                VkExtent2D extent,
                                                std::string& error)
{
    if (extent.width == 0 || extent.height == 0) {
        error = "invalid Vulkan offline render extent";
        return VulkanOfflineStatus::InvalidArgument;
    }
    if (image_ != VK_NULL_HANDLE && extent.width == extent_.width &&
        extent.height == extent_.height) {
        return VulkanOfflineStatus::Ok;
    }
    shutdown(context.device());

    const VkPhysicalDeviceLimits& limits = context.properties().limits;
    if (extent.width > limits.maxImageDimension2D ||
        extent.height > limits.maxImageDimension2D) {
        error = "render extent exceeds maxImageDimension2D";
        return VulkanOfflineStatus::Unsupported;
    }
    VkFormatProperties format_properties{};
    vkGetPhysicalDeviceFormatProperties(
        context.physical_device(), VK_FORMAT_R32G32B32A32_SFLOAT,
        &format_properties);
    if ((format_properties.optimalTilingFeatures &
         VK_FORMAT_FEATURE_STORAGE_IMAGE_BIT) == 0) {
        error = "device does not support RGBA32F storage images";
        return VulkanOfflineStatus::Unsupported;
    }

    VkImageCreateInfo info{};
    info.sType = VK_STRUCTURE_TYPE_IMAGE_CREATE_INFO;
    info.imageType = VK_IMAGE_TYPE_2D;
    info.format = VK_FORMAT_R32G32B32A32_SFLOAT;
    info.extent = {extent.width, extent.height, 1};
    info.mipLevels = 1;
    info.arrayLayers = 1;
    info.samples = VK_SAMPLE_COUNT_1_BIT;
    info.tiling = VK_IMAGE_TILING_OPTIMAL;
    info.usage = VK_IMAGE_USAGE_STORAGE_BIT | VK_IMAGE_USAGE_TRANSFER_SRC_BIT;
    info.sharingMode = VK_SHARING_MODE_EXCLUSIVE;
    info.initialLayout = VK_IMAGE_LAYOUT_UNDEFINED;
    if (vkCreateImage(context.device(), &info, nullptr, &image_) != VK_SUCCESS) {
        error = "vkCreateImage failed for the offline radiance target";
        return VulkanOfflineStatus::DeviceError;
    }

    VkMemoryRequirements requirements{};
    vkGetImageMemoryRequirements(context.device(), image_, &requirements);
    VkMemoryAllocateInfo allocation{};
    allocation.sType = VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO;
    allocation.allocationSize = requirements.size;
    allocation.memoryTypeIndex = mortis::findMemoryType(
        context.physical_device(), requirements.memoryTypeBits,
        VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT);
    if (allocation.memoryTypeIndex == UINT32_MAX ||
        vkAllocateMemory(context.device(), &allocation, nullptr, &memory_) !=
            VK_SUCCESS ||
        vkBindImageMemory(context.device(), image_, memory_, 0) != VK_SUCCESS) {
        shutdown(context.device());
        error = "failed to allocate offline radiance target memory";
        return VulkanOfflineStatus::DeviceError;
    }

    VkImageViewCreateInfo view{};
    view.sType = VK_STRUCTURE_TYPE_IMAGE_VIEW_CREATE_INFO;
    view.image = image_;
    view.viewType = VK_IMAGE_VIEW_TYPE_2D;
    view.format = VK_FORMAT_R32G32B32A32_SFLOAT;
    view.subresourceRange.aspectMask = VK_IMAGE_ASPECT_COLOR_BIT;
    view.subresourceRange.levelCount = 1;
    view.subresourceRange.layerCount = 1;
    if (vkCreateImageView(context.device(), &view, nullptr, &view_) !=
        VK_SUCCESS) {
        shutdown(context.device());
        error = "vkCreateImageView failed for the offline radiance target";
        return VulkanOfflineStatus::DeviceError;
    }
    extent_ = extent;
    layout_ = VK_IMAGE_LAYOUT_UNDEFINED;
    return VulkanOfflineStatus::Ok;
}

void VulkanOfflineTarget::shutdown(VkDevice device) noexcept
{
    if (device != VK_NULL_HANDLE) {
        if (view_ != VK_NULL_HANDLE) {
            vkDestroyImageView(device, view_, nullptr);
        }
        if (image_ != VK_NULL_HANDLE) {
            vkDestroyImage(device, image_, nullptr);
        }
        if (memory_ != VK_NULL_HANDLE) {
            vkFreeMemory(device, memory_, nullptr);
        }
    }
    view_ = VK_NULL_HANDLE;
    image_ = VK_NULL_HANDLE;
    memory_ = VK_NULL_HANDLE;
    extent_ = {};
    layout_ = VK_IMAGE_LAYOUT_UNDEFINED;
}

void VulkanOfflineTarget::transition(VkCommandBuffer command,
                                     VkImageLayout new_layout,
                                     VkAccessFlags src_access,
                                     VkAccessFlags dst_access,
                                     VkPipelineStageFlags src_stage,
                                     VkPipelineStageFlags dst_stage) noexcept
{
    if (image_ == VK_NULL_HANDLE || layout_ == new_layout) {
        return;
    }
    VkImageMemoryBarrier barrier{};
    barrier.sType = VK_STRUCTURE_TYPE_IMAGE_MEMORY_BARRIER;
    barrier.oldLayout = layout_;
    barrier.newLayout = new_layout;
    barrier.srcQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED;
    barrier.dstQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED;
    barrier.image = image_;
    barrier.subresourceRange.aspectMask = VK_IMAGE_ASPECT_COLOR_BIT;
    barrier.subresourceRange.baseMipLevel = 0;
    barrier.subresourceRange.levelCount = 1;
    barrier.subresourceRange.baseArrayLayer = 0;
    barrier.subresourceRange.layerCount = 1;
    barrier.srcAccessMask = src_access;
    barrier.dstAccessMask = dst_access;
    vkCmdPipelineBarrier(command, src_stage, dst_stage, 0, 0, nullptr, 0,
                         nullptr, 1, &barrier);
    layout_ = new_layout;
}

void VulkanOfflineTarget::copyToBuffer(VkCommandBuffer command,
                                       VkBuffer buffer) const noexcept
{
    VkBufferImageCopy region{};
    region.imageSubresource.aspectMask = VK_IMAGE_ASPECT_COLOR_BIT;
    region.imageSubresource.mipLevel = 0;
    region.imageSubresource.baseArrayLayer = 0;
    region.imageSubresource.layerCount = 1;
    region.imageExtent = {extent_.width, extent_.height, 1};
    vkCmdCopyImageToBuffer(command, image_,
                           VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL, buffer, 1,
                           &region);
}

} // namespace tenon::render
