#include "reconstruction.h"

static void transition(Gpu* g, Surface* s, VkImageLayout from, VkImageLayout to, VkAccessFlags src,
                       VkAccessFlags dst) {
    VkImageMemoryBarrier b = {.sType = VK_STRUCTURE_TYPE_IMAGE_MEMORY_BARRIER,
                              .srcAccessMask = src,
                              .dstAccessMask = dst,
                              .oldLayout = from,
                              .newLayout = to,
                              .srcQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED,
                              .dstQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED,
                              .image = s->image,
                              .subresourceRange = s->range};
    VkPipelineStageFlags prev = 0;
    if (src & (VK_ACCESS_TRANSFER_WRITE_BIT | VK_ACCESS_TRANSFER_READ_BIT))
        prev |= VK_PIPELINE_STAGE_TRANSFER_BIT;
    if (src & (VK_ACCESS_SHADER_READ_BIT | VK_ACCESS_SHADER_WRITE_BIT))
        prev |= VK_PIPELINE_STAGE_COMPUTE_SHADER_BIT;
    if (!prev)
        prev = VK_PIPELINE_STAGE_TOP_OF_PIPE_BIT;
    VkPipelineStageFlags next = (dst & (VK_ACCESS_TRANSFER_READ_BIT | VK_ACCESS_TRANSFER_WRITE_BIT))
                                    ? VK_PIPELINE_STAGE_TRANSFER_BIT
                                    : VK_PIPELINE_STAGE_COMPUTE_SHADER_BIT;
    vkCmdPipelineBarrier(g->cmd, prev, next, 0, 0, NULL, 0, NULL, 1, &b);
}

static VkBufferImageCopy region(Surface* s) {
    return (VkBufferImageCopy){.imageSubresource = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 0, 1},
                               .imageExtent = s->extent};
}

static bool upload(Gpu* g, Surface* s, VkExtent3D extent, bool blit) {
    if (!extent.width || !extent.height || extent.depth != 1 || extent.width > s->extent.width ||
        extent.height > s->extent.height)
        return false;
    if (!buffer_sync(&g->d, &s->staging, false))
        return false;
    transition(g, s, VK_IMAGE_LAYOUT_UNDEFINED, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, 0,
               VK_ACCESS_TRANSFER_WRITE_BIT);
    VkBufferImageCopy copy = region(s);
    copy.imageExtent = extent;
    vkCmdCopyBufferToImage(g->cmd, s->staging.buffer, s->image,
                           VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, 1, &copy);
    if (blit)
        transition(g, s, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL,
                   VK_ACCESS_TRANSFER_WRITE_BIT, VK_ACCESS_TRANSFER_READ_BIT);
    else
        transition(g, s, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL,
                   VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL, VK_ACCESS_TRANSFER_WRITE_BIT,
                   VK_ACCESS_SHADER_READ_BIT);
    return true;
}

/** Keep guides on device between tracing and NGX. Plane offsets use float components per
 * pixel, with wider formats first to preserve texel alignment on the partial edge tiles.
 */
void surface_guides(Gpu* g, Tile tile, Tile core, uint32_t options) {
    Reconstruction* r = g->guides;
    uint32_t pixels = tile.width * tile.height;
    uint32_t skip = (core.y - tile.y) * tile.width + core.x - tile.x;
    size_t start = (options & FILM_VARIANCE) ? align_up(pixels * sizeof(float), sizeof(Vec4)) : 0;
    start += pixels * sizeof(Vec4);
    static const unsigned slots[] = {INPUT_DIFFUSE, INPUT_SPECULAR, INPUT_NORMAL, INPUT_MOTION,
                                     INPUT_DEPTH,   INPUT_DISTANCE, INPUT_HDR};
    static const unsigned offsets[] = {0, 4, 8, 12, 14, 15};
    static const unsigned channels[] = {4, 4, 4, 2, 1, 1};
    const bool rr = r->count == GUIDE_COUNT;
    const unsigned first = rr ? 0 : 3;
    const unsigned last = (options & FILM_PARTICLE_BIAS) ? 7 : 6;
    for (unsigned i = first; i <= last; ++i) {
        if (!rr && i == 5)
            continue;
        Surface* s = i == 7 ? &r->bias : r->images + slots[i];
        if (!core.x && !core.y)
            transition(g, s, VK_IMAGE_LAYOUT_UNDEFINED, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, 0,
                       VK_ACCESS_TRANSFER_WRITE_BIT);
        VkBufferImageCopy copy = region(s);
        copy.bufferRowLength = tile.width;
        if (i == 7) {
            size_t planes = rr ? GUIDE_FLOATS : MOTION_DEPTH_FLOATS;
            copy.bufferOffset = start + (planes * pixels + skip) * sizeof(float);
        } else if (slots[i] == INPUT_HDR)
            copy.bufferOffset = skip * sizeof(Vec4);
        else {
            size_t offset = (offsets[i] - offsets[first]) * pixels + skip * channels[i];
            copy.bufferOffset = start + offset * sizeof(float);
        }
        copy.imageOffset = (VkOffset3D){(int32_t)core.x, (int32_t)core.y, 0};
        copy.imageExtent = (VkExtent3D){core.width, core.height, 1};
        vkCmdCopyBufferToImage(g->cmd, g->filtered.buffer, s->image,
                               VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, 1, &copy);
        if (core.x + core.width == r->active.width && core.y + core.height == r->active.height)
            transition(g, s, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL,
                       VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL, VK_ACCESS_TRANSFER_WRITE_BIT,
                       VK_ACCESS_SHADER_READ_BIT);
    }
}

bool surface_upload(Gpu* g, Surface* s) {
    return upload(g, s, s->extent, false);
}

bool surface_region(Gpu* g, Surface* s, VkExtent3D extent) {
    return upload(g, s, extent, false);
}

bool surface_blit_upload(Gpu* g, Surface* s) {
    return upload(g, s, s->extent, true);
}

void surface_blit_sampled(Gpu* g, Surface* s) {
    transition(g, s, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL,
               VK_ACCESS_SHADER_READ_BIT, VK_ACCESS_TRANSFER_READ_BIT);
}

void surface_blit_output(Gpu* g, Surface* s) {
    transition(g, s, VK_IMAGE_LAYOUT_GENERAL, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL,
               VK_ACCESS_SHADER_WRITE_BIT, VK_ACCESS_TRANSFER_READ_BIT);
}

void surface_target(Gpu* g, Surface* s) {
    transition(g, s, VK_IMAGE_LAYOUT_UNDEFINED, VK_IMAGE_LAYOUT_GENERAL, 0,
               VK_ACCESS_SHADER_WRITE_BIT);
}

/** Submit the recorded work before exposing a coherent mapped output to the host. */
bool surface_download(Gpu* g, Surface* s) {
    if (!s->staging.mapped)
        return false;
    surface_blit_output(g, s);
    return surface_read(g, s);
}

/** Read a transfer source without changing the layout needed for a subsequent presentation. */
bool surface_read(Gpu* g, Surface* s) {
    if (!s->staging.mapped)
        return false;
    VkBufferImageCopy copy = region(s);
    vkCmdCopyImageToBuffer(g->cmd, s->image, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL,
                           s->staging.buffer, 1, &copy);
    VkMemoryBarrier b = {.sType = VK_STRUCTURE_TYPE_MEMORY_BARRIER,
                         .srcAccessMask = VK_ACCESS_TRANSFER_WRITE_BIT,
                         .dstAccessMask = VK_ACCESS_HOST_READ_BIT};
    vkCmdPipelineBarrier(g->cmd, VK_PIPELINE_STAGE_TRANSFER_BIT, VK_PIPELINE_STAGE_HOST_BIT, 0, 1,
                         &b, 0, NULL, 0, NULL);
    gpu_time_mark(g, TIME_DOWNLOAD);
    return commands_submit(g) && buffer_sync(&g->d, &s->staging, true);
}

/** Sample the tone-mapped image directly. It may already have been used for
 * readback, so order both its compute write and any intervening transfer. */
void surface_sample_output(Gpu* g, Surface* s) {
    transition(g, s, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL,
               VK_ACCESS_SHADER_WRITE_BIT | VK_ACCESS_TRANSFER_READ_BIT, VK_ACCESS_SHADER_READ_BIT);
}

/** Restore the transfer source even when the compositor never presents the mixed image. */
void surface_read_general(Gpu* g, Surface* s, bool begin) {
    if (begin)
        transition(g, s, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL, VK_IMAGE_LAYOUT_GENERAL,
                   VK_ACCESS_SHADER_WRITE_BIT | VK_ACCESS_TRANSFER_READ_BIT,
                   VK_ACCESS_SHADER_READ_BIT);
    else
        transition(g, s, VK_IMAGE_LAYOUT_GENERAL, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL,
                   VK_ACCESS_SHADER_READ_BIT, VK_ACCESS_TRANSFER_READ_BIT);
}

/** Copy byte coverage with four-pixel row padding into an R8 sampled image. */
void surface_copy_alpha(Gpu* g, Surface* s, const Buffer* packed) {
    VkMemoryBarrier ready = {.sType = VK_STRUCTURE_TYPE_MEMORY_BARRIER,
                             .srcAccessMask = VK_ACCESS_SHADER_WRITE_BIT,
                             .dstAccessMask = VK_ACCESS_TRANSFER_READ_BIT};
    vkCmdPipelineBarrier(g->cmd, VK_PIPELINE_STAGE_COMPUTE_SHADER_BIT,
                         VK_PIPELINE_STAGE_TRANSFER_BIT, 0, 1, &ready, 0, NULL, 0, NULL);
    transition(g, s, VK_IMAGE_LAYOUT_UNDEFINED, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, 0,
               VK_ACCESS_TRANSFER_WRITE_BIT);
    VkBufferImageCopy copy = region(s);
    copy.bufferRowLength = (s->extent.width + 3) & ~3u;
    vkCmdCopyBufferToImage(g->cmd, packed->buffer, s->image, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL,
                           1, &copy);
    transition(g, s, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL,
               VK_ACCESS_TRANSFER_WRITE_BIT, VK_ACCESS_SHADER_READ_BIT);
}
