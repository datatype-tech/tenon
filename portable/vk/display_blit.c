#ifdef TENON_COMPUTE
#include "display.h"
#include "live.h"
#include <string.h>

static void transition(VkImage image, VkImageLayout before, VkImageLayout after, bool window) {
    bool done = after == VK_IMAGE_LAYOUT_PRESENT_SRC_KHR;
    VkImageMemoryBarrier barrier = {
        .sType = VK_STRUCTURE_TYPE_IMAGE_MEMORY_BARRIER,
        .srcAccessMask = before == VK_IMAGE_LAYOUT_UNDEFINED ? 0 : VK_ACCESS_MEMORY_WRITE_BIT,
        .dstAccessMask = done ? 0
                         : after == VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL
                             ? VK_ACCESS_TRANSFER_READ_BIT
                             : VK_ACCESS_TRANSFER_WRITE_BIT,
        .oldLayout = before,
        .newLayout = after,
        .srcQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED,
        .dstQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED,
        .image = image,
        .subresourceRange = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 1, 0, 1}};
    vk.CmdPipelineBarrier(
        vk.cmd, window ? VK_PIPELINE_STAGE_TRANSFER_BIT : VK_PIPELINE_STAGE_ALL_COMMANDS_BIT,
        done ? VK_PIPELINE_STAGE_BOTTOM_OF_PIPE_BIT : VK_PIPELINE_STAGE_TRANSFER_BIT, 0, 0, NULL, 0,
        NULL, 1, &barrier);
}

/** Blit in the same submission that writes the source. This avoids host
 * readback of interpolated frames and keeps the output letterboxed like input. */
static void draw(const LiveImage* image, VkImageLayout layout, VkImage dest) {
    const VkExtent2D extent = display.chain.extent;
    const Box2 box = port_letterbox(extent.width, extent.height);
    VkImageLayout to = VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL;
    transition(image->image, layout, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL, false);
    transition(dest, VK_IMAGE_LAYOUT_UNDEFINED, to, true);
    if (box.w != (int)extent.width || box.h != (int)extent.height) {
        VkClearColorValue black = {.float32 = {0, 0, 0, 1}};
        VkImageSubresourceRange range = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 1, 0, 1};
        display.CmdClearColorImage(vk.cmd, dest, to, &black, 1, &range);
        transition(dest, to, to, true);
    }
    VkImageBlit region = {.srcSubresource = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 0, 1},
                          .srcOffsets = {{0}, {(int)image->width, (int)image->height, 1}},
                          .dstSubresource = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 0, 1},
                          .dstOffsets = {{box.x, box.y, 0}, {box.x + box.w, box.y + box.h, 1}}};
    display.CmdBlitImage(vk.cmd, image->image, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL, dest, to, 1,
                         &region, VK_FILTER_LINEAR);
    transition(dest, to, VK_IMAGE_LAYOUT_PRESENT_SRC_KHR, true);
}

bool display_blit(const LiveImage* source, VkImageLayout layout, bool real) {
    DisplayChain* s = &display.chain;
    display.delivered = false;
    PresentKind kind = !real               ? PRESENT_GENERATED
                       : display.frame_due ? PRESENT_REAL
                                           : PRESENT_REDRAW;
    if (real)
        display.frame_due = false;
    uint32_t index = 0;
    VkResult code = VK_ERROR_OUT_OF_DATE_KHR;
    if (s->handle && !s->stale)
        code = display.AcquireNextImageKHR(vk.device, s->handle, 1000000000u, s->acquired,
                                           VK_NULL_HANDLE, &index);
    if (code == VK_ERROR_OUT_OF_DATE_KHR || code == VK_TIMEOUT) {
        s->stale = true;
        pacing_skip(&display.pacing, kind, code);
        if (kind == PRESENT_REAL)
            display_reset_markers();
        return compute_submit();
    }
    if (code == VK_SUBOPTIMAL_KHR)
        s->stale = true;
    else if (code != VK_SUCCESS)
        return false;
    draw(source, layout, s->images[index]);
    return display_submit(index, kind);
}

static bool allocate(unsigned w, unsigned h) {
    if (display.input.width == w && display.input.height == h)
        return true;
    live_free_image(&display.input, &display.memory);
    return (uint64_t)w * h <= UINT32_MAX / 4 &&
           storage_create(&display.staging, w * h * 4, VK_BUFFER_USAGE_TRANSFER_SRC_BIT, false) &&
           live_allocate(&display.input, &display.memory, VK_FORMAT_B8G8R8A8_UNORM, w, h, false);
}

bool display_pixels(void) {
    if (display.retained) {
        const LiveImage* image = display.retained;
        display.retained = NULL;
        return compute_record() &&
               display_blit(image, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL, true);
    }
    unsigned w = screen.width, h = screen.height;
    if (!allocate(w, h) || !compute_record())
        return false;
    memcpy(display.staging.mapped, screen.pixels, (size_t)w * h * 4);
    VkBufferImageCopy region = {.imageSubresource = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 0, 1},
                                .imageExtent = {w, h, 1}};
    const VkImageLayout dst = VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL;
    transition(display.input.image, VK_IMAGE_LAYOUT_UNDEFINED, dst, false);
    vk.CmdCopyBufferToImage(vk.cmd, display.staging.object, display.input.image, dst, 1, &region);
    return display_blit(&display.input, dst, true);
}
#endif
