#include "present_internal.h"
#include <SDL3/SDL_timer.h>
#include <math.h>
#include <stdlib.h>

static void barrier(Gpu* g, VkImage dest, VkImageLayout from, VkImageLayout to) {
    bool finish = to == VK_IMAGE_LAYOUT_PRESENT_SRC_KHR;
    bool start = from == VK_IMAGE_LAYOUT_UNDEFINED;
    VkImageMemoryBarrier b = {.sType = VK_STRUCTURE_TYPE_IMAGE_MEMORY_BARRIER,
                              .srcAccessMask = start ? 0 : VK_ACCESS_TRANSFER_WRITE_BIT,
                              .dstAccessMask = finish ? 0 : VK_ACCESS_TRANSFER_WRITE_BIT,
                              .oldLayout = from,
                              .newLayout = to,
                              .srcQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED,
                              .dstQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED,
                              .image = dest,
                              .subresourceRange = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 1, 0, 1}};
    vkCmdPipelineBarrier(g->cmd, VK_PIPELINE_STAGE_TRANSFER_BIT,
                         finish ? VK_PIPELINE_STAGE_BOTTOM_OF_PIPE_BIT
                                : VK_PIPELINE_STAGE_TRANSFER_BIT,
                         0, 0, NULL, 0, NULL, 1, &b);
}

/** Apply the same centered viewport as the SDL path, including black bars at non-native aspect. */
static void blit(Presentation* p, Surface* input, VkImage dest) {
    Gpu* g = p->gpu;
    int dw = p->swap.extent.width, dh = p->swap.extent.height;
    int sw = input->extent.width, sh = input->extent.height;
    float scale = fminf((float)dw / sw, (float)dh / sh);
    int width = (int)fmaxf(1, roundf(scale * sw)), height = (int)fmaxf(1, roundf(scale * sh));
    int x = (dw - width) / 2, y = (dh - height) / 2;
    VkImageLayout to = VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL;
    barrier(g, dest, VK_IMAGE_LAYOUT_UNDEFINED, to);
    if (dw != width || dh != height) {
        VkClearColorValue black = {.float32 = {0, 0, 0, 1}};
        vkCmdClearColorImage(g->cmd, dest, to, &black, 1, &input->range);
        barrier(g, dest, to, to);
    }
    VkImageBlit region = {.srcSubresource = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 0, 1},
                          .srcOffsets = {{0, 0, 0}, {sw, sh, 1}},
                          .dstSubresource = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 0, 1},
                          .dstOffsets = {{x, y, 0}, {x + width, y + height, 1}}};
    vkCmdBlitImage(g->cmd, input->image, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL, dest, to, 1, &region,
                   VK_FILTER_LINEAR);
    barrier(g, dest, to, VK_IMAGE_LAYOUT_PRESENT_SRC_KHR);
}

static uint64_t present_clock(void) {
    return SDL_GetTicksNS() / 1000;
}

static bool submit(Presentation* p, uint32_t index, PresentKind kind) {
    bool real = kind == PRESENT_REAL;
    Swapchain* s = &p->swap;
    Gpu* g = p->gpu;
    VkPipelineStageFlags wait = VK_PIPELINE_STAGE_TRANSFER_BIT;
    VkSubmitInfo info = {.sType = VK_STRUCTURE_TYPE_SUBMIT_INFO,
                         .waitSemaphoreCount = 1,
                         .pWaitSemaphores = &s->acquired,
                         .pWaitDstStageMask = &wait,
                         .commandBufferCount = 1,
                         .pCommandBuffers = &g->cmd,
                         .signalSemaphoreCount = 1,
                         .pSignalSemaphores = &s->ready[index]};
    VkLatencySubmissionPresentIdNV attribution;
    latency_attribute(g, &info, &attribution);
    if (kind != PRESENT_REDRAW)
        gpu_time_mark(g, TIME_BLIT);
    if (!VK_OK(vkEndCommandBuffer(g->cmd)) ||
        !VK_OK(vkResetFences(g->d.device, 1, &s->submitted)) ||
        !VK_OK(vkQueueSubmit(g->d.queue, 1, &info, s->submitted)))
        return false;
    VkPresentIdKHR id = {.sType = VK_STRUCTURE_TYPE_PRESENT_ID_KHR,
                         .swapchainCount = 1,
                         .pPresentIds = &p->timing.frame};
    VkPresentInfoKHR present = {.sType = VK_STRUCTURE_TYPE_PRESENT_INFO_KHR,
                                .pNext = real && p->timing.rendering ? &id : NULL,
                                .waitSemaphoreCount = 1,
                                .pWaitSemaphores = &s->ready[index],
                                .swapchainCount = 1,
                                .pSwapchains = &s->chain,
                                .pImageIndices = &index};
    if (real)
        latency_present(p, true);
    VkResult status =
        pacing_present(&p->pacing, vkQueuePresentKHR, g->d.queue, &present, kind, present_clock);
    if (real)
        latency_present(p, false);
    if (status == VK_ERROR_OUT_OF_DATE_KHR || status == VK_SUBOPTIMAL_KHR)
        s->stale = true;
    else if (!VK_OK(status))
        return false;
    if (kind != PRESENT_REDRAW && (status == VK_SUCCESS || status == VK_SUBOPTIMAL_KHR) &&
        getenv("TENON_NGX_TRACE"))
        fprintf(stderr, "Tenon Vulkan swapchain: presented %s\n", real ? "real" : "intermediate");
    /** Completion of this submission lets the renderer reuse its command pool and upload buffer.
     * The presentation engine may still own this particular backbuffer and its semaphore. */
    if (!VK_OK(vkWaitForFences(g->d.device, 1, &s->submitted, VK_TRUE, UINT64_MAX)))
        return false;
    if (g->profile.pool)
        gpu_time_collect(g);
    return true;
}

bool swapchain_blit(Presentation* p, Surface* image, PresentKind kind) {
    if (!swapchain_size(p))
        return false;
    Swapchain* s = &p->swap;
    uint32_t index = 0;
    VkResult status = VK_ERROR_OUT_OF_DATE_KHR;
    if (!s->stale && s->chain)
        status = vkAcquireNextImageKHR(p->gpu->d.device, s->chain, 1000000000ULL, s->acquired,
                                       VK_NULL_HANDLE, &index);
    if (status == VK_ERROR_OUT_OF_DATE_KHR || status == VK_TIMEOUT) {
        s->stale = true;
        pacing_skip(&p->pacing, kind, status);
        if (kind == PRESENT_REAL)
            p->timing.simulation = p->timing.rendering = false;
        return commands_submit(p->gpu);
    }
    if (status == VK_SUBOPTIMAL_KHR)
        s->stale = true;
    else if (!VK_OK(status))
        return false;
    blit(p, image, s->images[index]);
    return submit(p, index, kind);
}
