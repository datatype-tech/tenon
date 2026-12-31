#ifdef TENON_COMPUTE
#include "context.h"
#include "../../native/assets/page_vulkan.h"
#include "monitor.h"

void storage_release(Storage* s) {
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
        storage_release(&vk.io[i]);
    for (int i = 0; i < 6; i++)
        storage_release(&vk.upload[i]);
    storage_release(&vk.retired);
    free(vk.packed);
}

bool storage_create(Storage* s, uint32_t size, VkBufferUsageFlags usage, bool local) {
    storage_release(s);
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

/** Film and TAA history can only shrink on a cold frame. Other buffers
 * wait 60 submissions to avoid churn at LOD edges. */
bool storage_resize(int i, uint32_t n, bool reset) {
    Storage* s = &vk.io[i];
    if (!s->object || n > s->size)
        return true;
    bool spare = n <= s->size / 2 && s->size - n >= 4 * 1024 * 1024;
    if (i == 6 || i == 7)
        return spare && reset;
    s->idle = spare ? s->idle + 1 : 0;
    return s->idle >= 60;
}

bool storage_allocate(int i, uint32_t n) {
    Storage* s = &vk.io[i];
    if (n > vk.max_range)
        return false;
    uint32_t bytes = n ? n : 64;
    if (bytes <= vk.max_range - 4095)
        bytes = (bytes + 4095) & ~4095u;
    VkBufferUsageFlags flags = VK_BUFFER_USAGE_STORAGE_BUFFER_BIT;
    if (i == 4 || i == 5)
        flags |= VK_BUFFER_USAGE_TRANSFER_SRC_BIT;
    if (i < 6)
        flags |= VK_BUFFER_USAGE_TRANSFER_DST_BIT;
    if (!storage_create(s, bytes, flags, i != 7))
        return false;
    if (i < 6 && s->mapped && vk.upload[i].object)
        storage_release(&vk.upload[i]);
    VkBufferUsageFlags staging = VK_BUFFER_USAGE_TRANSFER_SRC_BIT;
    if (i == 4)
        staging |= VK_BUFFER_USAGE_TRANSFER_DST_BIT;
    if (i < 6 && !s->mapped && !storage_create(&vk.upload[i], bytes, staging, false))
        return false;
    storage_bind(i, s);
    return true;
}

void storage_bind(unsigned i, const Storage* s) {
    VkDescriptorBufferInfo buffer = {s->object, 0, s->size};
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
}

void storage_upload(int i, const void* src, uint32_t offset, uint32_t length) {
    Storage* s = &vk.io[i];
    uint8_t* target = s->mapped ? s->mapped : vk.upload[i].mapped;
    const uint8_t* data = src ? (const uint8_t*)src + offset : NULL;
    if (data && i == 4)
        offset += TVT_MARK_WORDS * 4;
    if (data)
        memcpy(target + offset, data, length);
    else
        memset(target + offset, 0, length);
    if (!s->mapped) {
        VkBufferCopy region = {offset, offset, length};
        vk.CmdCopyBuffer(vk.cmd, vk.upload[i].object, s->object, 1, &region);
    }
}
#endif
