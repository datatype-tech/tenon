#include "reconstruction.h"

void surface_free(Device* d, Surface* s) {
    d->surface_bytes -= s->bytes;
    buffer_free(d, &s->staging);
    vkDestroyImageView(d->device, s->view, NULL);
    vkDestroyImage(d->device, s->image, NULL);
    vkFreeMemory(d->device, s->memory, NULL);
    *s = (Surface){0};
}

bool surface_create(Device* d, Surface* s, VkFormat format, unsigned stride, bool output,
                    uint32_t w, uint32_t h) {
    if (!w || !h || w > d->properties.limits.maxImageDimension2D ||
        h > d->properties.limits.maxImageDimension2D)
        return false;
    s->extent = (VkExtent3D){w, h, 1};
    s->format = format;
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
    if (format == VK_FORMAT_R8G8B8A8_UNORM || format == VK_FORMAT_R8_UNORM)
        info.usage |= VK_IMAGE_USAGE_TRANSFER_SRC_BIT | VK_IMAGE_USAGE_SAMPLED_BIT;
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
    if (!VK_OK(vkCreateImageView(d->device, &view, NULL, &s->view)))
        return false;
    VkBufferUsageFlags usage =
        output ? VK_BUFFER_USAGE_TRANSFER_DST_BIT : VK_BUFFER_USAGE_TRANSFER_SRC_BIT;
    if (stride && !buffer_create(d, &s->staging, (size_t)stride * w * h, usage, true))
        return false;
    s->bytes = req.size + s->staging.size;
    d->surface_bytes += s->bytes;
    return true;
}

/** Allocate a staging buffer only when a CPU consumer actually requests these pixels. */
bool surface_staging(Device* d, Surface* s, unsigned stride, VkBufferUsageFlags usage) {
    if (s->staging.mapped)
        return true;
    size_t bytes = (size_t)s->extent.width * s->extent.height * stride;
    if (!buffer_create(d, &s->staging, bytes, usage, true)) {
        buffer_free(d, &s->staging);
        return false;
    }
    s->bytes += s->staging.size;
    d->surface_bytes += s->staging.size;
    return true;
}
