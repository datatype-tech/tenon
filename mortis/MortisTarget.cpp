#include "mortis/MortisTarget.h"

#include <cstring>

#include "mortis/MortisBuffer.h"
#include "render/VulkanContext.h"

namespace tenon::mortis {

bool MortisTarget::initialize(VulkanContext& context, VkExtent2D extent,
                              std::string& error)
{
    return create(context, extent, error);
}

bool MortisTarget::resize(VulkanContext& context, VkExtent2D extent,
                          std::string& error)
{
    if (extent.width == extent_.width && extent.height == extent_.height &&
        image_ != VK_NULL_HANDLE) {
        return true;
    }
    shutdown(context.device());
    return create(context, extent, error);
}

void MortisTarget::shutdown(VkDevice device) noexcept
{
    if (view_ != VK_NULL_HANDLE) {
        vkDestroyImageView(device, view_, nullptr);
        view_ = VK_NULL_HANDLE;
    }
    if (image_ != VK_NULL_HANDLE) {
        vkDestroyImage(device, image_, nullptr);
        image_ = VK_NULL_HANDLE;
    }
    if (memory_ != VK_NULL_HANDLE) {
        vkFreeMemory(device, memory_, nullptr);
        memory_ = VK_NULL_HANDLE;
    }
    extent_ = {};
    layout_ = VK_IMAGE_LAYOUT_UNDEFINED;
}

VkDescriptorImageInfo MortisTarget::descriptor() const noexcept
{
    VkDescriptorImageInfo info{};
    info.imageView = view_;
    info.imageLayout = VK_IMAGE_LAYOUT_GENERAL;
    return info;
}

void MortisTarget::transition(VkCommandBuffer command,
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

bool MortisTarget::readPixels(VulkanContext& context, void* pixels,
                              size_t pixel_bytes, uint32_t* out_width,
                              uint32_t* out_height, std::string& error)
{
    if (pixels == nullptr || image_ == VK_NULL_HANDLE) {
        error = "target is not initialized";
        return false;
    }
    const VkDeviceSize required =
        static_cast<VkDeviceSize>(extent_.width) * extent_.height * 4u;
    if (pixel_bytes < required) {
        error = "pixel buffer is too small";
        return false;
    }

    MortisBuffer readback;
    if (!createHostVisibleBuffer(context.physical_device(), context.device(),
                                 required, VK_BUFFER_USAGE_TRANSFER_DST_BIT,
                                 readback, error)) {
        return false;
    }

    VkCommandPoolCreateInfo pool_info{};
    pool_info.sType = VK_STRUCTURE_TYPE_COMMAND_POOL_CREATE_INFO;
    pool_info.flags = VK_COMMAND_POOL_CREATE_TRANSIENT_BIT;
    pool_info.queueFamilyIndex = context.queue_family();
    VkCommandPool pool = VK_NULL_HANDLE;
    vkCreateCommandPool(context.device(), &pool_info, nullptr, &pool);

    VkCommandBufferAllocateInfo alloc{};
    alloc.sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_ALLOCATE_INFO;
    alloc.commandPool = pool;
    alloc.level = VK_COMMAND_BUFFER_LEVEL_PRIMARY;
    alloc.commandBufferCount = 1;
    VkCommandBuffer command = VK_NULL_HANDLE;
    vkAllocateCommandBuffers(context.device(), &alloc, &command);

    VkCommandBufferBeginInfo begin{};
    begin.sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO;
    begin.flags = VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT;
    vkBeginCommandBuffer(command, &begin);
    transition(command, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL,
               VK_ACCESS_MEMORY_READ_BIT, VK_ACCESS_TRANSFER_READ_BIT,
               VK_PIPELINE_STAGE_ALL_COMMANDS_BIT,
               VK_PIPELINE_STAGE_TRANSFER_BIT);

    VkBufferImageCopy region{};
    region.imageSubresource.aspectMask = VK_IMAGE_ASPECT_COLOR_BIT;
    region.imageSubresource.mipLevel = 0;
    region.imageSubresource.baseArrayLayer = 0;
    region.imageSubresource.layerCount = 1;
    region.imageExtent = {extent_.width, extent_.height, 1};
    vkCmdCopyImageToBuffer(command, image_,
                           VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL,
                           readback.buffer, 1, &region);
    vkEndCommandBuffer(command);

    VkSubmitInfo submit{};
    submit.sType = VK_STRUCTURE_TYPE_SUBMIT_INFO;
    submit.commandBufferCount = 1;
    submit.pCommandBuffers = &command;
    if (vkQueueSubmit(context.graphics_queue(), 1, &submit, VK_NULL_HANDLE) !=
            VK_SUCCESS ||
        vkQueueWaitIdle(context.graphics_queue()) != VK_SUCCESS) {
        error = "pixel readback submission failed";
        vkDestroyCommandPool(context.device(), pool, nullptr);
        readback.destroy(context.device());
        return false;
    }

    std::memcpy(pixels, readback.mapped, static_cast<size_t>(required));
    if (out_width != nullptr) {
        *out_width = extent_.width;
    }
    if (out_height != nullptr) {
        *out_height = extent_.height;
    }
    vkDestroyCommandPool(context.device(), pool, nullptr);
    readback.destroy(context.device());
    return true;
}

bool MortisTarget::create(VulkanContext& context, VkExtent2D extent,
                          std::string& error)
{
    if (extent.width == 0 || extent.height == 0) {
        error = "invalid target extent";
        return false;
    }
    VkImageCreateInfo info{};
    info.sType = VK_STRUCTURE_TYPE_IMAGE_CREATE_INFO;
    info.imageType = VK_IMAGE_TYPE_2D;
    info.format = format_;
    info.extent = {extent.width, extent.height, 1};
    info.mipLevels = 1;
    info.arrayLayers = 1;
    info.samples = VK_SAMPLE_COUNT_1_BIT;
    info.tiling = VK_IMAGE_TILING_OPTIMAL;
    info.usage = VK_IMAGE_USAGE_STORAGE_BIT |
                 VK_IMAGE_USAGE_TRANSFER_SRC_BIT |
                 VK_IMAGE_USAGE_SAMPLED_BIT;
    info.sharingMode = VK_SHARING_MODE_EXCLUSIVE;
    info.initialLayout = VK_IMAGE_LAYOUT_UNDEFINED;
    if (vkCreateImage(context.device(), &info, nullptr, &image_) != VK_SUCCESS) {
        error = "vkCreateImage failed for Mortis target";
        return false;
    }

    VkMemoryRequirements requirements{};
    vkGetImageMemoryRequirements(context.device(), image_, &requirements);
    VkMemoryAllocateInfo allocate{};
    allocate.sType = VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO;
    allocate.allocationSize = requirements.size;
    allocate.memoryTypeIndex = findMemoryType(
        context.physical_device(), requirements.memoryTypeBits,
        VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT);
    if (allocate.memoryTypeIndex == UINT32_MAX ||
        vkAllocateMemory(context.device(), &allocate, nullptr, &memory_) !=
            VK_SUCCESS ||
        vkBindImageMemory(context.device(), image_, memory_, 0) != VK_SUCCESS) {
        error = "failed to allocate Mortis target memory";
        return false;
    }

    VkImageViewCreateInfo view{};
    view.sType = VK_STRUCTURE_TYPE_IMAGE_VIEW_CREATE_INFO;
    view.image = image_;
    view.viewType = VK_IMAGE_VIEW_TYPE_2D;
    view.format = format_;
    view.subresourceRange.aspectMask = VK_IMAGE_ASPECT_COLOR_BIT;
    view.subresourceRange.levelCount = 1;
    view.subresourceRange.layerCount = 1;
    if (vkCreateImageView(context.device(), &view, nullptr, &view_) !=
        VK_SUCCESS) {
        error = "vkCreateImageView failed for Mortis target";
        return false;
    }
    extent_ = extent;
    layout_ = VK_IMAGE_LAYOUT_UNDEFINED;
    return true;
}

} // namespace tenon::mortis
