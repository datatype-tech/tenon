#ifdef TENON_COMPUTE
#include "interpolation.h"
#include "display.h"
#include "../src/review.h"

static void transition(VkImage image, VkImageLayout old, VkImageLayout layout) {
    VkImageMemoryBarrier barrier = {
        .sType = VK_STRUCTURE_TYPE_IMAGE_MEMORY_BARRIER,
        .oldLayout = old,
        .newLayout = layout,
        .srcAccessMask = old == VK_IMAGE_LAYOUT_UNDEFINED ? 0 : VK_ACCESS_MEMORY_WRITE_BIT,
        .dstAccessMask = VK_ACCESS_MEMORY_READ_BIT | VK_ACCESS_MEMORY_WRITE_BIT,
        .srcQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED,
        .dstQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED,
        .image = image,
        .subresourceRange = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 1, 0, 1}};
    vk.CmdPipelineBarrier(vk.cmd, VK_PIPELINE_STAGE_ALL_COMMANDS_BIT,
                          VK_PIPELINE_STAGE_ALL_COMMANDS_BIT, 0, 0, NULL, 0, NULL, 1, &barrier);
}

static VkBufferImageCopy region(const LiveImage* image, unsigned slot) {
    return (VkBufferImageCopy){.bufferOffset = 4u * slot * sequence.pixels,
                               .imageSubresource = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 0, 1},
                               .imageExtent = {image->width, image->height, 1}};
}

static void upload(const LiveImage* image, unsigned slot) {
    VkBufferImageCopy copy = region(image, slot);
    const VkImageLayout dst = VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL;
    transition(image->image, VK_IMAGE_LAYOUT_UNDEFINED, dst);
    vk.CmdCopyBufferToImage(vk.cmd, sequence.exchange.object, image->image, dst, 1, &copy);
    transition(image->image, dst, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL);
}

/** The feature reads each camera pair several times. Only the first dispatch
 * needs an upload. Reset outputs are intentionally never presented or read. */
bool live_intermediate(void) {
    LiveInterpolation* fg = &sequence.images;
    if (!compute_record())
        return false;
    if (fg->index == 1) {
        upload(&fg->backbuffer, 0);
        upload(&fg->hudless, 1);
        if (fg->alpha.image)
            upload(&fg->alpha, sequence.alpha_slot);
    }
    const VkImage output = fg->output.image;
    transition(output, VK_IMAGE_LAYOUT_UNDEFINED, VK_IMAGE_LAYOUT_GENERAL);
    if (!live_check(live.api->generate(&live.frame, fg), "frame generation"))
        return false;
    if (!fg->reset && port_vulkan_window && !port_review_sample)
        return display_blit(&fg->output, VK_IMAGE_LAYOUT_GENERAL, false);
    if (!fg->reset) {
        VkBufferImageCopy copy = region(&fg->output, 2);
        VkImageLayout src = VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL;
        transition(output, VK_IMAGE_LAYOUT_GENERAL, src);
        vk.CmdCopyImageToBuffer(vk.cmd, output, src, sequence.exchange.object, 1, &copy);
        compute_sync(VK_PIPELINE_STAGE_TRANSFER_BIT, VK_ACCESS_TRANSFER_WRITE_BIT,
                     VK_PIPELINE_STAGE_HOST_BIT, VK_ACCESS_HOST_READ_BIT);
        if (port_vulkan_window)
            return display_blit(&fg->output, src, false);
    }
    return compute_submit();
}
#endif
