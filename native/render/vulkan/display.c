#include "display.h"
#include <math.h>
#include <string.h>

/** NGX writes and the tone mapper reads the same storage image in GENERAL layout. */
static void barrier(Gpu* g, Surface* hdr) {
    VkImageMemoryBarrier b = {.sType = VK_STRUCTURE_TYPE_IMAGE_MEMORY_BARRIER,
                              .srcAccessMask = VK_ACCESS_SHADER_WRITE_BIT,
                              .dstAccessMask = VK_ACCESS_SHADER_READ_BIT,
                              .oldLayout = VK_IMAGE_LAYOUT_GENERAL,
                              .newLayout = VK_IMAGE_LAYOUT_GENERAL,
                              .srcQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED,
                              .dstQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED,
                              .image = hdr->image,
                              .subresourceRange = hdr->range};
    vkCmdPipelineBarrier(g->cmd, VK_PIPELINE_STAGE_COMPUTE_SHADER_BIT,
                         VK_PIPELINE_STAGE_COMPUTE_SHADER_BIT, 0, 0, NULL, 0, NULL, 1, &b);
}

bool display_encode(Gpu* g, Reconstruction* r, Frame* f) {
    ToneMap* t = r->display;
    if (!t || r != g->guides)
        return false;
    t->layers.recording = t->layers.composed = false;
    t->ready = t->rgba_read = t->linear_read = false;
    uint32_t* invalid = t->status.mapped;
    *invalid = 0;
    if (!buffer_sync(&g->d, &t->status, false))
        return false;
    Surface* hdr = r->images + OUTPUT_HDR;
    ToneSettings settings = {(float)exp2(f->device_exposure), (uint32_t)f->device_tone};
    barrier(g, hdr);
    surface_target(g, &t->rgba);
    vkCmdBindPipeline(g->cmd, VK_PIPELINE_BIND_POINT_COMPUTE, t->kernel.pipeline);
    vkCmdBindDescriptorSets(g->cmd, VK_PIPELINE_BIND_POINT_COMPUTE, t->kernel.layout, 0, 1,
                            &t->kernel.set, 0, NULL);
    vkCmdPushConstants(g->cmd, t->kernel.layout, VK_SHADER_STAGE_COMPUTE_BIT, 0, sizeof(settings),
                       &settings);
    vkCmdDispatch(g->cmd, (f->resolved_width + 7) / 8, (f->resolved_height + 7) / 8, 1);
    surface_blit_output(g, hdr);
    surface_blit_output(g, &t->rgba);
    VkMemoryBarrier done = {.sType = VK_STRUCTURE_TYPE_MEMORY_BARRIER,
                            .srcAccessMask = VK_ACCESS_SHADER_WRITE_BIT,
                            .dstAccessMask = VK_ACCESS_HOST_READ_BIT};
    vkCmdPipelineBarrier(g->cmd, VK_PIPELINE_STAGE_COMPUTE_SHADER_BIT, VK_PIPELINE_STAGE_HOST_BIT,
                         0, 1, &done, 0, NULL, 0, NULL);
    gpu_time_mark(g, TIME_TONE);
    if (!commands_submit(g) || !buffer_sync(&g->d, &t->status, true) || *invalid)
        return false;
    f->resolved_written = f->resolved_count;
    t->ready = true;
    return true;
}

static ToneMap* active(Gpu* g) {
    ToneMap* t = g && g->guides ? g->guides->display : NULL;
    return t && t->ready ? t : NULL;
}

bool display_matches(const Frame* f, double exposure, int tone) {
    return f && f->device_output && f->completed && exposure == f->device_exposure &&
           tone == f->device_tone && active(f->gpu);
}

/** Keep the mapped view until the next evaluation. Calling sample after saving a PFM does
 * not copy the full HDR image again. Counts include pixel payloads only. */
static bool readback(Gpu* g, Surface* s, unsigned stride, bool* cached) {
    if (!*cached)
        *cached = surface_readback(g, s, stride);
    return *cached;
}

const Vec4* display_linear(const Frame* f) {
    Gpu* g = f->gpu;
    ToneMap* t = active(g);
    if (!t)
        return NULL;
    Surface* s = g->guides->images + OUTPUT_HDR;
    return readback(g, s, sizeof(Vec4), &t->linear_read) ? s->staging.mapped : NULL;
}

bool display_read_rgb(const Frame* f) {
    ToneMap* t = active(f->gpu);
    if (!t || !f->display || f->display_count != f->resolved_count ||
        !readback(f->gpu, &t->rgba, 4, &t->rgba_read))
        return false;
    const uint8_t* rgba = t->rgba.staging.mapped;
    for (size_t i = 0; i < f->display_count; i++)
        memcpy(f->display + i * 3, rgba + i * 4, 3);
    return true;
}

Surface* display_sampled(Gpu* g, VkExtent3D extent) {
    ToneMap* t = active(g);
    if (!t || t->rgba.extent.width != extent.width || t->rgba.extent.height != extent.height)
        return NULL;
    hud_encode(g, t);
    Surface* s = hud_result(t);
    surface_sample_output(g, s);
    return s;
}
