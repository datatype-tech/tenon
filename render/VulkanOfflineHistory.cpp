#include "render/VulkanOfflineHistory.h"

#include "mortis/MortisBuffer.h"
#include "render/VulkanContext.h"

namespace tenon::render {
namespace {

void barrier(VkCommandBuffer command, VkImage image, VkImageLayout old_layout,
             VkImageLayout new_layout, VkAccessFlags src_access,
             VkAccessFlags dst_access, VkPipelineStageFlags src_stage,
             VkPipelineStageFlags dst_stage)
{
    VkImageMemoryBarrier image_barrier{};
    image_barrier.sType = VK_STRUCTURE_TYPE_IMAGE_MEMORY_BARRIER;
    image_barrier.oldLayout = old_layout;
    image_barrier.newLayout = new_layout;
    image_barrier.srcQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED;
    image_barrier.dstQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED;
    image_barrier.image = image;
    image_barrier.subresourceRange.aspectMask = VK_IMAGE_ASPECT_COLOR_BIT;
    image_barrier.subresourceRange.levelCount = 1;
    image_barrier.subresourceRange.layerCount = 1;
    image_barrier.srcAccessMask = src_access;
    image_barrier.dstAccessMask = dst_access;
    vkCmdPipelineBarrier(command, src_stage, dst_stage, 0, 0, nullptr, 0,
                         nullptr, 1, &image_barrier);
}

} // namespace

VulkanOfflineStatus VulkanOfflineHistory::ensure(VulkanContext& context,
                                                 VkExtent2D extent,
                                                 std::string& error)
{
    if (extent.width == 0 || extent.height == 0) {
        error = "invalid history extent";
        return VulkanOfflineStatus::InvalidArgument;
    }
    if (image_ != VK_NULL_HANDLE && extent.width == extent_.width &&
        extent.height == extent_.height) {
        return VulkanOfflineStatus::Ok;
    }
    shutdown(context.device());
    VkImageCreateInfo info{};
    info.sType = VK_STRUCTURE_TYPE_IMAGE_CREATE_INFO;
    info.imageType = VK_IMAGE_TYPE_2D;
    info.format = VK_FORMAT_R32G32B32A32_SFLOAT;
    info.extent = {extent.width, extent.height, 1};
    info.mipLevels = 1;
    info.arrayLayers = 1;
    info.samples = VK_SAMPLE_COUNT_1_BIT;
    info.tiling = VK_IMAGE_TILING_OPTIMAL;
    info.usage = VK_IMAGE_USAGE_STORAGE_BIT | VK_IMAGE_USAGE_TRANSFER_DST_BIT |
                 VK_IMAGE_USAGE_TRANSFER_SRC_BIT;
    info.sharingMode = VK_SHARING_MODE_EXCLUSIVE;
    info.initialLayout = VK_IMAGE_LAYOUT_UNDEFINED;
    if (vkCreateImage(context.device(), &info, nullptr, &image_) != VK_SUCCESS) {
        error = "vkCreateImage failed for temporal history";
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
        error = "failed to allocate temporal history memory";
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
        error = "vkCreateImageView failed for temporal history";
        return VulkanOfflineStatus::DeviceError;
    }
    extent_ = extent;
    layout_ = VK_IMAGE_LAYOUT_UNDEFINED;
    cleared_ = false;
    return VulkanOfflineStatus::Ok;
}

void VulkanOfflineHistory::shutdown(VkDevice device) noexcept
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
    image_ = VK_NULL_HANDLE;
    memory_ = VK_NULL_HANDLE;
    view_ = VK_NULL_HANDLE;
    extent_ = {};
    layout_ = VK_IMAGE_LAYOUT_UNDEFINED;
    cleared_ = false;
}

void VulkanOfflineHistory::clear(VkCommandBuffer command,
                                 const VkClearColorValue& color,
                                 VkAccessFlags src_access,
                                 VkPipelineStageFlags src_stage) noexcept
{
    if (image_ == VK_NULL_HANDLE || cleared_) {
        return;
    }
    barrier(command, image_, layout_, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL,
            src_access, VK_ACCESS_TRANSFER_WRITE_BIT, src_stage,
            VK_PIPELINE_STAGE_TRANSFER_BIT);
    layout_ = VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL;
    VkImageSubresourceRange range{};
    range.aspectMask = VK_IMAGE_ASPECT_COLOR_BIT;
    range.levelCount = 1;
    range.layerCount = 1;
    vkCmdClearColorImage(command, image_, layout_, &color, 1, &range);
    transition(command, VK_IMAGE_LAYOUT_GENERAL,
               VK_ACCESS_TRANSFER_WRITE_BIT, VK_ACCESS_SHADER_READ_BIT,
               VK_PIPELINE_STAGE_TRANSFER_BIT,
               VK_PIPELINE_STAGE_RAY_TRACING_SHADER_BIT_KHR);
    cleared_ = true;
}

void VulkanOfflineHistory::transition(
    VkCommandBuffer command, VkImageLayout new_layout,
    VkAccessFlags src_access, VkAccessFlags dst_access,
    VkPipelineStageFlags src_stage, VkPipelineStageFlags dst_stage) noexcept
{
    if (image_ == VK_NULL_HANDLE || layout_ == new_layout) {
        return;
    }
    barrier(command, image_, layout_, new_layout, src_access, dst_access,
            src_stage, dst_stage);
    layout_ = new_layout;
}

void VulkanOfflineHistory::copyFrom(VkCommandBuffer command, VkImage source,
                                    VkExtent2D extent) noexcept
{
    if (source == VK_NULL_HANDLE || image_ == VK_NULL_HANDLE) {
        return;
    }
    VkImageCopy copy{};
    copy.srcSubresource.aspectMask = VK_IMAGE_ASPECT_COLOR_BIT;
    copy.srcSubresource.layerCount = 1;
    copy.dstSubresource.aspectMask = VK_IMAGE_ASPECT_COLOR_BIT;
    copy.dstSubresource.layerCount = 1;
    copy.extent = {extent.width, extent.height, 1};
    vkCmdCopyImage(command, source, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL,
                   image_, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, 1, &copy);
}

} // namespace tenon::render
