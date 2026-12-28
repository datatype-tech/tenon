#ifdef TENON_COMPUTE
#include "context.h"
#include "../../native/assets/page_vulkan.h"
#include "monitor.h"

static void release(Storage* s) {
    if (s->mapped)
        vk.UnmapMemory(vk.device, s->memory);
    if (s->object)
        vk.DestroyBuffer(vk.device, s->object, NULL);
    if (s->memory)
        vk.FreeMemory(vk.device, s->memory, NULL);
    *s = (Storage){0};
}

void compute_free_buffers(void) {
    for (int i = 0; i <= GPU_BUFFERS; i++)
        release(&vk.io[i]);
    for (int i = 0; i < 6; i++)
        release(&vk.upload[i]);
    free(vk.packed);
}

static bool create(Storage* s, uint32_t size, VkBufferUsageFlags usage, bool local) {
    release(s);
    VkBufferCreateInfo info = {.sType = VK_STRUCTURE_TYPE_BUFFER_CREATE_INFO,
                               .size = size,
                               .usage = usage,
                               .sharingMode = VK_SHARING_MODE_EXCLUSIVE};
    if (vk.CreateBuffer(vk.device, &info, NULL, &s->object) != VK_SUCCESS)
        return false;
    VkMemoryRequirements req;
    vk.GetBufferMemoryRequirements(vk.device, s->object, &req);
    const uint32_t host =
        VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT;
    uint32_t required = local ? VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT : host;
    uint32_t prefer = local ? host : VK_MEMORY_PROPERTY_HOST_CACHED_BIT;
    int idx = -1;
    for (uint32_t i = 0; i < vk.memory.memoryTypeCount; i++) {
        VkMemoryPropertyFlags flags = vk.memory.memoryTypes[i].propertyFlags;
        if ((req.memoryTypeBits & (1u << i)) && (flags & required) == required) {
            if (idx < 0)
                idx = i;
            if ((flags & prefer) == prefer) {
                idx = i;
                break;
            }
        }
    }
    if (idx < 0)
        return false;
    VkMemoryAllocateInfo alloc = {.sType = VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO,
                                  .allocationSize = req.size,
                                  .memoryTypeIndex = idx};
    if (vk.AllocateMemory(vk.device, &alloc, NULL, &s->memory) != VK_SUCCESS ||
        vk.BindBufferMemory(vk.device, s->object, s->memory, 0) != VK_SUCCESS)
        return false;
    if (!local || ((vk.memory.memoryTypes[idx].propertyFlags & host) == host &&
                   (usage & VK_BUFFER_USAGE_TRANSFER_DST_BIT))) {
        if (vk.MapMemory(vk.device, s->memory, 0, size, 0, &s->mapped) != VK_SUCCESS)
            return false;
    }
    s->heap = vk.memory.memoryTypes[idx].heapIndex;
    s->size = size;
    return true;
}

// Film and TAA history can only shrink on a cold frame. Other buffers
// wait 60 submissions to avoid churn at LOD edges.
static bool resize_buffer(int i, uint32_t n, bool reset) {
    Storage* s = &vk.io[i];
    if (!s->object || n > s->size)
        return true;
    bool spare = n <= s->size / 2 && s->size - n >= 4 * 1024 * 1024;
    if (i == 6 || i == 7)
        return spare && reset;
    s->idle = spare ? s->idle + 1 : 0;
    return s->idle >= 60;
}

static bool allocate(int i, uint32_t n) {
    Storage* s = &vk.io[i];
    if (n > vk.max_range)
        return false;
    uint32_t bytes = n ? n : 64;
    if (bytes <= vk.max_range - 4095)
        bytes = (bytes + 4095) & ~4095u;
    VkBufferUsageFlags flags = VK_BUFFER_USAGE_STORAGE_BUFFER_BIT;
    if (i < 6)
        flags |= VK_BUFFER_USAGE_TRANSFER_DST_BIT;
    if (!create(s, bytes, flags, i != 7))
        return false;
    if (i < 6 && s->mapped && vk.upload[i].object)
        release(&vk.upload[i]);
    if (i < 6 && !s->mapped &&
        !create(&vk.upload[i], bytes, VK_BUFFER_USAGE_TRANSFER_SRC_BIT, false))
        return false;
    VkDescriptorBufferInfo buffer = {s->object, 0, bytes};
    VkWriteDescriptorSet write = {.sType = VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET,
                                  .dstSet = vk.set[0],
                                  .dstBinding = i,
                                  .descriptorCount = 1,
                                  .descriptorType = VK_DESCRIPTOR_TYPE_STORAGE_BUFFER,
                                  .pBufferInfo = &buffer};
    if (i < GPU_BUFFERS)
        vk.UpdateDescriptorSets(vk.device, 1, &write, 0, NULL);
    if (i == 0 || i >= 6) {
        write.dstSet = vk.set[1];
        vk.UpdateDescriptorSets(vk.device, 1, &write, 0, NULL);
    }
    return true;
}

static void upload(int i, const void* src, uint32_t offset, uint32_t length) {
    Storage* s = &vk.io[i];
    uint8_t* target = s->mapped ? s->mapped : vk.upload[i].mapped;
    memcpy(target + offset, (const uint8_t*)src + offset, length);
    if (!s->mapped) {
        VkBufferCopy region = {offset, offset, length};
        vk.CmdCopyBuffer(vk.cmd, vk.upload[i].object, s->object, 1, &region);
    }
}

// Keep geometry and textures in local memory. Unified devices can write
// their storage directly. On discrete GPUs only changed inputs are copied.
bool compute_buffers(const PortPacket* p) {
    bool reset = !p->data[13][2] && !p->data[9][2] && !p->data[176][3];
    BufferMetrics bytes = {.active = p->pool.active, .resident = p->pool.resident,
                           .capacity = p->pool.capacity, .budget = p->pool.budget,
                           .hits = p->pool.hits, .evictions = p->pool.evictions};
    for (int i = 0; i < GPU_BUFFERS; i++) {
        uint32_t n = p->bytes[i];
        Storage* s = &vk.io[i];
        bool shrink = ((i == 1 && port_pressure.reclaimable) || i == 5) && s->size > n + 4095;
        bool fresh = shrink || resize_buffer(i, n, reset);
        if (fresh && !allocate(i, n))
            return false;
        bytes.used += n;
        if (i < 5)
            bytes.scene += s->size;
        else if (i == 5)
            bytes.texture = s->size;
        else
            bytes.film += s->size;
        if (i >= 6 || !n)
            continue;
        if (!fresh && i > 0 && i < 5 && vk.geometry == p->geometry)
            continue;
        if (!fresh && i == 5 && vk.atlas == p->atlas && vk.texels == n)
            continue;
        if (i == 1 && p->pool.active && !fresh) {
            for (uint32_t j = 0; j < p->pool.count; ++j) {
                PageSpan part = p->pool.writes[j];
                if (!part.bytes || part.bytes > n || part.start > n - part.bytes)
                    return false;
                upload(i, p->input[i], part.start, part.bytes);
                bytes.written += part.bytes;
                bytes.vertex_bytes += part.bytes;
            }
        } else {
            upload(i, p->input[i], 0, n);
            bytes.written += n;
            if (i == 1)
                bytes.vertex_bytes = n;
        }
    }
    const uint32_t scratch = p->data[184][3] ? p->width * p->height * 4 : 64;
    if (resize_buffer(GPU_BUFFERS, scratch, reset) && !allocate(GPU_BUFFERS, scratch))
        return false;
    if (p->data[184][3])
        bytes.used += scratch;
    bytes.film += vk.io[GPU_BUFFERS].size;
    bytes.total = bytes.scene + bytes.texture + bytes.film;
    if (vk.heap_feedback && port_pressure.samples % 30 == 0)
        tv_query(&port_pressure, vk.gpu, vk.io[1].heap, vk.GetPhysicalDeviceMemoryProperties2);
    tv_measure(&port_pressure, vk.max_range, bytes.total, vk.io[1].size,
               (uint64_t)p->pool.capacity * 96 * 48);
    metrics.buffers = bytes;
    vk.geometry = p->geometry;
    vk.atlas = p->atlas;
    vk.texels = p->bytes[5];
    return true;
}
#endif
