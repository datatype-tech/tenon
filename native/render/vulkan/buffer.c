#include "present.h"
#include <stdlib.h>
#include <string.h>

void buffer_free(Device* d, Buffer* b) {
    free(b->mirror);
    if (b->mapped)
        vkUnmapMemory(d->device, b->memory);
    if (b->buffer)
        vkDestroyBuffer(d->device, b->buffer, NULL);
    if (b->memory)
        vkFreeMemory(d->device, b->memory, NULL);
    *b = (Buffer){0};
}

static int memory_type(Device* d, uint32_t mask, bool host) {
    int best = -1, score = -1;
    for (uint32_t i = 0; i < d->memory.memoryTypeCount; ++i) {
        VkMemoryPropertyFlags flags = d->memory.memoryTypes[i].propertyFlags;
        if (!(mask & (1u << i)))
            continue;
        if (host && !(flags & VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT))
            continue;
        if (!host && !(flags & VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT))
            continue;
        int rank = (flags & VK_MEMORY_PROPERTY_HOST_COHERENT_BIT ? 2 : 0) +
                   (flags & VK_MEMORY_PROPERTY_HOST_CACHED_BIT ? 1 : 0);
        if (rank > score) {
            best = (int)i;
            score = rank;
        }
    }
    return best;
}

bool buffer_create(Device* d, Buffer* b, VkDeviceSize size, VkBufferUsageFlags usage, bool host) {
    if (!size)
        return false;
    if (b->size >= size)
        return true; /** Each buffer has one fixed purpose. */
    buffer_free(d, b);
    VkBufferCreateInfo info = {.sType = VK_STRUCTURE_TYPE_BUFFER_CREATE_INFO,
                               .size = size,
                               .usage = usage,
                               .sharingMode = VK_SHARING_MODE_EXCLUSIVE};
    if (!VK_OK(vkCreateBuffer(d->device, &info, NULL, &b->buffer)))
        return false;
    VkMemoryRequirements needs;
    vkGetBufferMemoryRequirements(d->device, b->buffer, &needs);
    int type = memory_type(d, needs.memoryTypeBits, host);
    if (type < 0) {
        fprintf(stderr, "Tenon Vulkan: no compatible memory type for buffer\n");
        goto fail;
    }
    VkMemoryAllocateFlagsInfo flags = {.sType = VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_FLAGS_INFO,
                                       .flags = VK_MEMORY_ALLOCATE_DEVICE_ADDRESS_BIT};
    VkMemoryAllocateInfo alloc = {
        .sType = VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO,
        .pNext = (usage & VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT) ? &flags : NULL,
        .allocationSize = needs.size,
        .memoryTypeIndex = (uint32_t)type};
    if (!VK_OK(vkAllocateMemory(d->device, &alloc, NULL, &b->memory)) ||
        !VK_OK(vkBindBufferMemory(d->device, b->buffer, b->memory, 0)))
        goto fail;
    b->heap = d->memory.memoryTypes[type].heapIndex;
    if (host) {
        b->cached =
            (d->memory.memoryTypes[type].propertyFlags & VK_MEMORY_PROPERTY_HOST_CACHED_BIT) != 0;
        b->coherent =
            (d->memory.memoryTypes[type].propertyFlags & VK_MEMORY_PROPERTY_HOST_COHERENT_BIT) != 0;
        if (!VK_OK(vkMapMemory(d->device, b->memory, 0, VK_WHOLE_SIZE, 0, &b->mapped)))
            goto fail;
    }
    if (usage & VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT) {
        VkBufferDeviceAddressInfo query = {.sType = VK_STRUCTURE_TYPE_BUFFER_DEVICE_ADDRESS_INFO,
                                           .buffer = b->buffer};
        b->address = vkGetBufferDeviceAddress(d->device, &query);
        if (!b->address)
            goto fail;
    }
    b->size = size;
    return true;
fail:
    buffer_free(d, b);
    return false;
}

bool buffer_sync(Device* d, Buffer* b, bool reading) {
    if (b->coherent)
        return true;
    VkMappedMemoryRange range = {
        .sType = VK_STRUCTURE_TYPE_MAPPED_MEMORY_RANGE, .memory = b->memory, .size = VK_WHOLE_SIZE};
    return reading ? VK_OK(vkInvalidateMappedMemoryRanges(d->device, 1, &range))
                   : VK_OK(vkFlushMappedMemoryRanges(d->device, 1, &range));
}

/** The full RT pipeline indexes contiguous vertices by primitive ID. Compare
 * aligned groups of 32 triangles in place, never reading write-combined memory.
 * An optional host mirror preserves the same behavior on discrete devices. */
bool buffer_vertices(Device* d, Buffer* b, const Vertex* data, size_t size) {
    return buffer_changed(d, b, data, size, 32 * 3 * sizeof(Vertex));
}

/** The last successful frame already uploaded the geometry. Only compare the vertex spans
 * whose material bindings changed, using the host mirror for write-combined device memory.
 */
bool buffer_bindings(Gpu* g, const Frame* f) {
    Buffer* b = &g->vertices;
    const size_t stride = 3 * sizeof(Vertex);
    const size_t size = f->triangles * stride;
    const uint8_t* src = (const uint8_t*)f->vertices;
    uint8_t* dst = b->mapped;
    const uint8_t* last = b->cached ? dst : b->mirror;
    if (!last || !dst || b->valid != size || f->bindings.count > BINDING_SPANS)
        return buffer_vertices(&g->d, b, f->vertices, size);
    b->written = 0;
    for (unsigned i = 0; i < f->bindings.count; ++i) {
        BindingSpan span = f->bindings.spans[i];
        const size_t offset = stride * span.first, bytes = stride * (span.end - span.first);
        if (!memcmp(last + offset, src + offset, bytes))
            continue;
        memcpy(dst + offset, src + offset, bytes);
        if (b->mirror)
            memcpy(b->mirror + offset, src + offset, bytes);
        b->written += bytes;
    }
    if (!b->written || buffer_sync(&g->d, b, false))
        return true;
    b->valid = 0;
    return false;
}

/** Upload only the changed blocks of a persistent read-only GPU input.
 * @param block Comparison granularity in bytes.
 */
bool buffer_changed(Device* d, Buffer* b, const void* data, size_t size, size_t block) {
    const uint8_t* src = data;
    uint8_t* dst = b->mapped;
    if (!dst || !src || !size || !block || size > b->size)
        return false;
    if (!b->cached && !b->mirror) {
        b->mirror = malloc(b->size);
        b->valid = 0;
    }
    const uint8_t* last = b->cached ? dst : b->mirror;
    b->written = 0;
    for (size_t off = 0; off < size; off += block) {
        const size_t n = size - off < block ? size - off : block;
        if (last && off + n <= b->valid && !memcmp(last + off, src + off, n))
            continue;
        memcpy(dst + off, src + off, n);
        if (b->mirror)
            memcpy(b->mirror + off, src + off, n);
        b->written += n;
    }
    b->valid = 0;
    if (b->written && !buffer_sync(d, b, false))
        return false;
    b->valid = size;
    return true;
}

bool commands_begin(Gpu* g) {
    VkCommandBufferBeginInfo info = {.sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO,
                                     .flags = VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT};
    if (!VK_OK(vkResetCommandPool(g->d.device, g->pool, 0)) ||
        !VK_OK(vkBeginCommandBuffer(g->cmd, &info)))
        return false;
    if (g->profile.pool)
        gpu_time_begin(g);
    return true;
}

bool commands_submit(Gpu* g) {
    VkSubmitInfo info = {.sType = VK_STRUCTURE_TYPE_SUBMIT_INFO,
                         .commandBufferCount = 1,
                         .pCommandBuffers = &g->cmd};
    VkLatencySubmissionPresentIdNV id;
    latency_attribute(g, &info, &id);
    if (!VK_OK(vkEndCommandBuffer(g->cmd)) ||
        !VK_OK(vkQueueSubmit(g->d.queue, 1, &info, VK_NULL_HANDLE)) ||
        !VK_OK(vkQueueWaitIdle(g->d.queue)))
        return false;
    if (g->profile.invocations.pending)
        gpu_counter_collect(g);
    if (g->profile.pool)
        gpu_time_collect(g);
    return true;
}
