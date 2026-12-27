#ifdef TENON_COMPUTE
#include "context.h"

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
    s->size = size;
    return true;
}

static bool grow(int i, uint32_t n) {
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

// Keep geometry and textures in local memory. Unified devices can write
// their storage directly. On discrete GPUs only changed inputs are copied.
bool compute_buffers(const PortPacket* p) {
    for (int i = 0; i < GPU_BUFFERS; i++) {
        uint32_t n = p->bytes[i];
        Storage* s = &vk.io[i];
        bool fresh = !s->object || n > s->size;
        if (fresh && !grow(i, n))
            return false;
        if (i >= 6 || !n)
            continue;
        if (!fresh && i > 0 && i < 5 && vk.geometry == p->geometry)
            continue;
        if (!fresh && i == 5 && vk.atlas == p->atlas && vk.texels == n)
            continue;
        if (s->mapped)
            memcpy(s->mapped, p->input[i], n);
        else {
            memcpy(vk.upload[i].mapped, p->input[i], n);
            VkBufferCopy region = {0, 0, n};
            vk.CmdCopyBuffer(vk.cmd, vk.upload[i].object, s->object, 1, &region);
        }
    }
    const uint32_t scratch = p->data[184][3] ? p->width * p->height * 4 : 64;
    if (scratch > vk.io[GPU_BUFFERS].size && !grow(GPU_BUFFERS, scratch))
        return false;
    vk.geometry = p->geometry;
    vk.atlas = p->atlas;
    vk.texels = p->bytes[5];
    return true;
}
#endif
