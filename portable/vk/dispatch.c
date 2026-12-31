#ifdef TENON_COMPUTE
#include "context.h"
#include "live.h"
#include "display.h"
#include "reconstruct.h"

void compute_sync(VkPipelineStageFlags src, VkAccessFlags before, VkPipelineStageFlags dst,
                  VkAccessFlags after) {
    VkMemoryBarrier barrier = {
        .sType = VK_STRUCTURE_TYPE_MEMORY_BARRIER, .srcAccessMask = before, .dstAccessMask = after};
    vk.CmdPipelineBarrier(vk.cmd, src, dst, 0, 1, &barrier, 0, NULL, 0, NULL);
}
bool compute_record(void) {
    VkCommandBufferBeginInfo begin = {.sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO,
                                      .flags = VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT};
    return vk.ResetCommandPool(vk.device, vk.commands, 0) == VK_SUCCESS &&
           vk.ResetFences(vk.device, 1, &vk.done) == VK_SUCCESS &&
           vk.BeginCommandBuffer(vk.cmd, &begin) == VK_SUCCESS;
}
bool compute_submit(void) {
    compute_sync(VK_PIPELINE_STAGE_COMPUTE_SHADER_BIT, VK_ACCESS_SHADER_WRITE_BIT,
                 VK_PIPELINE_STAGE_HOST_BIT, VK_ACCESS_HOST_READ_BIT);
    VkSubmitInfo work = {.sType = VK_STRUCTURE_TYPE_SUBMIT_INFO,
                         .commandBufferCount = 1,
                         .pCommandBuffers = &vk.cmd};
    VkLatencySubmissionPresentIdNV tag;
    timing_submit(display.revision, display.rendering ? display.frame : 0, &work, &tag);
    return vk.EndCommandBuffer(vk.cmd) == VK_SUCCESS &&
           vk.QueueSubmit(vk.queue, 1, &work, vk.done) == VK_SUCCESS &&
           vk.WaitForFences(vk.device, 1, &vk.done, VK_TRUE, UINT64_MAX) == VK_SUCCESS;
}
static bool submit(const PortPacket* p) {
    if (p->data[9][1] && !compute_debug_views())
        return false;
    if (!compute_record() || !compute_buffers(p))
        return false;
    const VkPipelineStageFlags cs = VK_PIPELINE_STAGE_COMPUTE_SHADER_BIT;
    const VkAccessFlags write = VK_ACCESS_SHADER_WRITE_BIT, read = VK_ACCESS_SHADER_READ_BIT;
    compute_sync(VK_PIPELINE_STAGE_TRANSFER_BIT | cs, VK_ACCESS_TRANSFER_WRITE_BIT | write, cs,
                 read | write);
    compute_clock_begin();
    bool estimate = !p->data[9][1] && p->data[9][2] + 1 < p->data[13][3];
    bool denoise = p->data[184][3] != 0;
    bool reconstruct = neural.active && !p->data[9][1];
    if (reconstruct && !live_record(p))
        return false;
    int bound = -1;
    for (int i = reconstruct ? 3 : p->data[13][2] > 0 ? 2 : 0; i < 4; i++) {
        if ((i == 1 && !estimate) || (i == 2 && !denoise))
            continue;
        int group = i >= 2;
        if (group != bound) {
            vk.CmdBindDescriptorSets(vk.cmd, VK_PIPELINE_BIND_POINT_COMPUTE, vk.layout[group], 0, 1,
                                     &vk.set[group], 0, NULL);
            bound = group;
        }
        if (i)
            compute_sync(cs, write, cs, read | write);
        vk.CmdBindPipeline(vk.cmd, VK_PIPELINE_BIND_POINT_COMPUTE, vk.pipeline[i]);
        unsigned w = i ? p->width : (unsigned)p->data[10][2];
        unsigned h = i ? p->height : (unsigned)p->data[10][3];
        /** Include a separate visibility dispatch in the same post interval. */
        if (i < 3 || !denoise)
            compute_clock_stamp(i >= 2 ? 2 : i, false);
        vk.CmdDispatch(vk.cmd, (w + 7) / 8, (h + 7) / 8, 1);
        if (i != 2)
            compute_clock_stamp(i == 3 ? 2 : i, true);
    }
    if (!p->feedback_bytes || p->data[13][2])
        return compute_submit();
    const uint32_t* marks = vk.io[4].mapped;
    if (!marks) {
        /** Reuse the upload prefix for the reverse transfer on discrete devices. */
        VkBufferCopy copy = {0, 0, p->feedback_bytes};
        VkPipelineStageFlags transfer = VK_PIPELINE_STAGE_TRANSFER_BIT;
        VkAccessFlags access = VK_ACCESS_TRANSFER_READ_BIT | VK_ACCESS_TRANSFER_WRITE_BIT;
        compute_sync(cs | transfer, write | access, transfer, access);
        vk.CmdCopyBuffer(vk.cmd, vk.io[4].object, vk.upload[4].object, 1, &copy);
        compute_sync(transfer, VK_ACCESS_TRANSFER_WRITE_BIT, VK_PIPELINE_STAGE_HOST_BIT,
                     VK_ACCESS_HOST_READ_BIT);
        marks = vk.upload[4].mapped;
    }
    if (!compute_submit())
        return false;
    page_feedback_merge(p->feedback, marks);
    return true;
}
static bool present(const PortPacket* p) {
    size_t n = (size_t)p->width * p->height;
    bool scale = p->width != (unsigned)screen.width || p->height != (unsigned)screen.height;
    if (scale && n > vk.capacity) {
        uint32_t* packed = realloc(vk.packed, n * 4);
        if (!packed)
            return false;
        vk.packed = packed;
        vk.capacity = n;
    }
    uint32_t* pixels = scale ? vk.packed : screen.pixels;
    const uint32_t* data = vk.io[7].mapped;
    if (neural.active && neural.generation && !p->data[9][1]) {
        if (scale)
            return false;
        live_background(data, p->pitch);
        return true;
    }
    for (unsigned y = 0; y < p->height; y++)
        memcpy(pixels + y * p->width, data + y * p->pitch, p->width * 4);
    if (scale)
        return port_blit((Surface){.width = p->width, .height = p->height, .pixels = pixels});
    return true;
}
int port_gpu_frame(const PortPacket* p) {
    display_render();
    if (submit(p) && (!neural.active || p->data[9][1] || live_complete()) && present(p)) {
        vk.image_width = (int)p->data[2][3];
        vk.image_height = (int)p->data[3][3];
        storage_release(&vk.retired);
        compute_clock_read();
        return 1;
    }
    bool strict = vk.strict;
    fprintf(stderr, "Tenon: Vulkan ray tracing failed%s\n", strict ? "" : ", using CPU rays");
    port_compute_stop();
    return strict ? -1 : 0;
}
#endif
