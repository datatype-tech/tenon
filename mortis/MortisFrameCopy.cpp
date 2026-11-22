#include "mortis/MortisFrameCopy.h"

#include "mortis/MortisTarget.h"
#include "render/VulkanSwapchain.h"

namespace tenon::mortis {

void transitionSwapchain(VkCommandBuffer command, VkImage image,
                         VkImageLayout old_layout,
                         VkImageLayout new_layout, VkAccessFlags src_access,
                         VkAccessFlags dst_access,
                         VkPipelineStageFlags src_stage,
                         VkPipelineStageFlags dst_stage)
{
    VkImageMemoryBarrier barrier{};
    barrier.sType = VK_STRUCTURE_TYPE_IMAGE_MEMORY_BARRIER;
    barrier.oldLayout = old_layout;
    barrier.newLayout = new_layout;
    barrier.srcQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED;
    barrier.dstQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED;
    barrier.image = image;
    barrier.subresourceRange.aspectMask = VK_IMAGE_ASPECT_COLOR_BIT;
    barrier.subresourceRange.baseMipLevel = 0;
    barrier.subresourceRange.levelCount = 1;
    barrier.subresourceRange.baseArrayLayer = 0;
    barrier.subresourceRange.layerCount = 1;
    barrier.srcAccessMask = src_access;
    barrier.dstAccessMask = dst_access;
    vkCmdPipelineBarrier(command, src_stage, dst_stage, 0, 0, nullptr, 0,
                         nullptr, 1, &barrier);
}

void copyRadiance(VkCommandBuffer command, const MortisTarget& target,
                  VulkanSwapchain& swapchain, uint32_t image_index)
{
    const VkImage swapchain_image = swapchain.image(image_index);
    const VkExtent2D extent = target.extent();
    if (target.format() == swapchain.format()) {
        VkImageCopy copy{};
        copy.srcSubresource.aspectMask = VK_IMAGE_ASPECT_COLOR_BIT;
        copy.srcSubresource.layerCount = 1;
        copy.dstSubresource.aspectMask = VK_IMAGE_ASPECT_COLOR_BIT;
        copy.dstSubresource.layerCount = 1;
        copy.extent = {extent.width, extent.height, 1};
        vkCmdCopyImage(command, target.image(),
                       VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL, swapchain_image,
                       VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, 1, &copy);
        return;
    }

    VkImageBlit blit{};
    blit.srcSubresource.aspectMask = VK_IMAGE_ASPECT_COLOR_BIT;
    blit.srcSubresource.layerCount = 1;
    blit.srcOffsets[1] = {static_cast<int32_t>(extent.width),
                          static_cast<int32_t>(extent.height), 1};
    blit.dstSubresource.aspectMask = VK_IMAGE_ASPECT_COLOR_BIT;
    blit.dstSubresource.layerCount = 1;
    blit.dstOffsets[1] = {static_cast<int32_t>(extent.width),
                          static_cast<int32_t>(extent.height), 1};
    vkCmdBlitImage(command, target.image(),
                   VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL, swapchain_image,
                   VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, 1, &blit,
                   VK_FILTER_LINEAR);
}

} // namespace tenon::mortis
