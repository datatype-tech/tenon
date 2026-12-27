#include "reconstruction.h"
#include <math.h>
#include <string.h>

void reconstruction_free(Gpu* g, Reconstruction* bridge) {
    for (unsigned i = 0; i < IMAGE_COUNT; i++) {
        Surface* s = bridge->images + i;
        buffer_free(&g->d, &s->staging);
        vkDestroyImageView(g->d.device, s->view, NULL);
        vkDestroyImage(g->d.device, s->image, NULL);
        vkFreeMemory(g->d.device, s->memory, NULL);
        *s = (Surface){0};
    }
}

static bool surface(Device* d, Surface* s, unsigned slot, uint32_t w, uint32_t h) {
    const VkFormat formats[] = {VK_FORMAT_R32G32B32A32_SFLOAT, VK_FORMAT_R32_SFLOAT,
                                VK_FORMAT_R32G32_SFLOAT, VK_FORMAT_R32G32B32A32_SFLOAT};
    const size_t stride[] = {16, 4, 8, 16};
    bool output = slot == OUTPUT_HDR;
    s->extent = (VkExtent3D){w, h, 1};
    s->format = formats[slot];
    s->range = (VkImageSubresourceRange){VK_IMAGE_ASPECT_COLOR_BIT, 0, 1, 0, 1};
    VkImageCreateInfo info = {
        .sType = VK_STRUCTURE_TYPE_IMAGE_CREATE_INFO,
        .imageType = VK_IMAGE_TYPE_2D,
        .extent = s->extent,
        .format = s->format,
        .mipLevels = 1,
        .arrayLayers = 1,
        .samples = VK_SAMPLE_COUNT_1_BIT,
        .tiling = VK_IMAGE_TILING_OPTIMAL,
        .usage = output ? VK_IMAGE_USAGE_STORAGE_BIT | VK_IMAGE_USAGE_TRANSFER_SRC_BIT
                        : VK_IMAGE_USAGE_SAMPLED_BIT | VK_IMAGE_USAGE_TRANSFER_DST_BIT};
    if (!VK_OK(vkCreateImage(d->device, &info, NULL, &s->image)))
        return false;
    VkMemoryRequirements req;
    vkGetImageMemoryRequirements(d->device, s->image, &req);
    uint32_t i = 0;
    for (; i < d->memory.memoryTypeCount; i++)
        if ((req.memoryTypeBits & (1u << i)) &&
            (d->memory.memoryTypes[i].propertyFlags & VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT))
            break;
    VkMemoryAllocateInfo allocation = {.sType = VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO,
                                       .allocationSize = req.size,
                                       .memoryTypeIndex = i};
    if (i == d->memory.memoryTypeCount ||
        !VK_OK(vkAllocateMemory(d->device, &allocation, NULL, &s->memory)) ||
        !VK_OK(vkBindImageMemory(d->device, s->image, s->memory, 0)))
        return false;
    VkImageViewCreateInfo view = {.sType = VK_STRUCTURE_TYPE_IMAGE_VIEW_CREATE_INFO,
                                  .image = s->image,
                                  .viewType = VK_IMAGE_VIEW_TYPE_2D,
                                  .format = s->format,
                                  .subresourceRange = s->range};
    return VK_OK(vkCreateImageView(d->device, &view, NULL, &s->view)) &&
           buffer_create(
               d, &s->staging, stride[slot] * w * h,
               output ? VK_BUFFER_USAGE_TRANSFER_DST_BIT : VK_BUFFER_USAGE_TRANSFER_SRC_BIT, true);
}

bool reconstruction_create(Gpu* g, Reconstruction* bridge, const Frame* f) {
    for (unsigned i = 0; i < IMAGE_COUNT; i++) {
        uint32_t w = i == OUTPUT_HDR ? f->resolved_width : f->scene.width;
        uint32_t h = i == OUTPUT_HDR ? f->resolved_height : f->scene.height;
        if (!surface(&g->d, bridge->images + i, i, w, h)) {
            reconstruction_free(g, bridge);
            return false;
        }
    }
    return true;
}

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
    VkPipelineStageFlags prev = src == VK_ACCESS_TRANSFER_WRITE_BIT ? VK_PIPELINE_STAGE_TRANSFER_BIT
                                : src ? VK_PIPELINE_STAGE_COMPUTE_SHADER_BIT
                                      : VK_PIPELINE_STAGE_TOP_OF_PIPE_BIT;
    VkPipelineStageFlags next = (dst & (VK_ACCESS_TRANSFER_READ_BIT | VK_ACCESS_TRANSFER_WRITE_BIT))
                                    ? VK_PIPELINE_STAGE_TRANSFER_BIT
                                    : VK_PIPELINE_STAGE_COMPUTE_SHADER_BIT;
    vkCmdPipelineBarrier(g->cmd, prev, next, 0, 0, NULL, 0, NULL, 1, &b);
}

static VkBufferImageCopy region(Surface* s) {
    return (VkBufferImageCopy){.imageSubresource = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 0, 1},
                               .imageExtent = s->extent};
}

// The film also carries CPU atmosphere and AOVs. Keep the sampled images stable
// across frames, updating their contents only after the preceding submission completes.
bool reconstruction_begin(Gpu* g, Reconstruction* bridge, const Frame* f) {
    Surface* surfaces = bridge->images;
    Vec4* color = surfaces[INPUT_HDR].staging.mapped;
    float* depth = surfaces[INPUT_DEPTH].staging.mapped;
    float* motion = surfaces[INPUT_MOTION].staging.mapped;
    Camera c = f->scene.current;
    float near = c.lens.z, far = c.lens.w;
    if (!(near > 0 && far > near))
        return false;
    for (size_t i = 0; i < f->pixel_count; i++) {
        Pixel p = f->pixels[i];
        color[i] = p.color_depth;
        color[i].w = 1;
        float z = p.color_depth.w;
        float projected = z > 0 ? (z - near) / (far - near) : 1;
        if (z > 0 && !c.origin.w)
            projected *= far / z;
        depth[i] = fmaxf(0, fminf(1, projected));
        motion[2 * i] = p.motion_id.x;
        motion[2 * i + 1] = p.motion_id.y;
    }
    if (!commands_begin(g))
        return false;
    for (unsigned i = 0; i < OUTPUT_HDR; i++) {
        Surface* s = surfaces + i;
        if (!buffer_sync(&g->d, &s->staging, false))
            return false;
        transition(g, s, VK_IMAGE_LAYOUT_UNDEFINED, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, 0,
                   VK_ACCESS_TRANSFER_WRITE_BIT);
        VkBufferImageCopy copy = region(s);
        vkCmdCopyBufferToImage(g->cmd, s->staging.buffer, s->image,
                               VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, 1, &copy);
        transition(g, s, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL,
                   VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL, VK_ACCESS_TRANSFER_WRITE_BIT,
                   VK_ACCESS_SHADER_READ_BIT);
    }
    transition(g, surfaces + OUTPUT_HDR, VK_IMAGE_LAYOUT_UNDEFINED, VK_IMAGE_LAYOUT_GENERAL, 0,
               VK_ACCESS_SHADER_WRITE_BIT);
    return true;
}

bool reconstruction_end(Gpu* g, Reconstruction* bridge, Frame* f) {
    Surface* s = bridge->images + OUTPUT_HDR;
    transition(g, s, VK_IMAGE_LAYOUT_GENERAL, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL,
               VK_ACCESS_SHADER_WRITE_BIT, VK_ACCESS_TRANSFER_READ_BIT);
    VkBufferImageCopy copy = region(s);
    vkCmdCopyImageToBuffer(g->cmd, s->image, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL,
                           s->staging.buffer, 1, &copy);
    VkMemoryBarrier b = {.sType = VK_STRUCTURE_TYPE_MEMORY_BARRIER,
                         .srcAccessMask = VK_ACCESS_TRANSFER_WRITE_BIT,
                         .dstAccessMask = VK_ACCESS_HOST_READ_BIT};
    vkCmdPipelineBarrier(g->cmd, VK_PIPELINE_STAGE_TRANSFER_BIT, VK_PIPELINE_STAGE_HOST_BIT, 0, 1,
                         &b, 0, NULL, 0, NULL);
    if (!commands_submit(g) || !buffer_sync(&g->d, &s->staging, true))
        return false;
    const Vec4* pixels = s->staging.mapped;
    for (size_t i = 0; i < f->resolved_count; i++) {
        if (!isfinite(pixels[i].x) || !isfinite(pixels[i].y) || !isfinite(pixels[i].z))
            return false;
    }
    memcpy(f->resolved, pixels, f->resolved_count * sizeof(Vec4));
    f->resolved_written = f->resolved_count;
    return true;
}
