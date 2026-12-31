#ifdef TENON_COMPUTE
#include "display.h"

static uint64_t present_clock(void) {
    return (uint64_t)(port_seconds() * 1000000.0);
}

bool display_submit(uint32_t index, PresentKind kind) {
    bool real = kind == PRESENT_REAL;
    DisplayChain* s = &display.chain;
    VkPipelineStageFlags wait = VK_PIPELINE_STAGE_TRANSFER_BIT;
    VkSubmitInfo work = {.sType = VK_STRUCTURE_TYPE_SUBMIT_INFO,
                         .waitSemaphoreCount = 1,
                         .pWaitSemaphores = &s->acquired,
                         .pWaitDstStageMask = &wait,
                         .commandBufferCount = 1,
                         .pCommandBuffers = &vk.cmd,
                         .signalSemaphoreCount = 1,
                         .pSignalSemaphores = &s->ready[index]};
    VkLatencySubmissionPresentIdNV tag;
    timing_submit(display.revision, display.rendering ? display.frame : 0, &work, &tag);
    if (vk.EndCommandBuffer(vk.cmd) != VK_SUCCESS ||
        vk.QueueSubmit(vk.queue, 1, &work, vk.done) != VK_SUCCESS)
        return false;
    VkPresentIdKHR id = {.sType = VK_STRUCTURE_TYPE_PRESENT_ID_KHR,
                         .swapchainCount = 1,
                         .pPresentIds = &display.frame};
    VkPresentInfoKHR present = {.sType = VK_STRUCTURE_TYPE_PRESENT_INFO_KHR,
                                .pNext = real && display.rendering ? &id : NULL,
                                .waitSemaphoreCount = 1,
                                .pWaitSemaphores = &s->ready[index],
                                .swapchainCount = 1,
                                .pSwapchains = &s->handle,
                                .pImageIndices = &index};
    if (real)
        display_marker(true);
    VkResult result = pacing_present(&display.pacing, display.QueuePresentKHR, vk.queue, &present,
                                     kind, present_clock);
    if (real)
        display_marker(false);
    if (result == VK_ERROR_OUT_OF_DATE_KHR || result == VK_SUBOPTIMAL_KHR)
        s->stale = true;
    else if (result != VK_SUCCESS)
        return false;
    display.delivered = result == VK_SUCCESS || result == VK_SUBOPTIMAL_KHR;
    if (kind != PRESENT_REDRAW && getenv("TENON_NGX_TRACE") && display.delivered)
        fprintf(stderr, "Tenon Vulkan swapchain: presented %s\n", real ? "real" : "intermediate");
    return vk.WaitForFences(vk.device, 1, &vk.done, VK_TRUE, UINT64_MAX) == VK_SUCCESS;
}
#endif
