#include "mortis/MortisBuffer.h"

namespace tenon::mortis {

uint32_t findMemoryType(VkPhysicalDevice physical, uint32_t type_bits,
                        VkMemoryPropertyFlags properties)
{
    VkPhysicalDeviceMemoryProperties memory{};
    vkGetPhysicalDeviceMemoryProperties(physical, &memory);
    for (uint32_t index = 0; index < memory.memoryTypeCount; ++index) {
        const bool type_ok = (type_bits & (1u << index)) != 0;
        const bool flags_ok =
            (memory.memoryTypes[index].propertyFlags & properties) == properties;
        if (type_ok && flags_ok) {
            return index;
        }
    }
    return UINT32_MAX;
}

void MortisBuffer::destroy(VkDevice device) noexcept
{
    if (mapped != nullptr) {
        vkUnmapMemory(device, memory);
        mapped = nullptr;
    }
    if (buffer != VK_NULL_HANDLE) {
        vkDestroyBuffer(device, buffer, nullptr);
        buffer = VK_NULL_HANDLE;
    }
    if (memory != VK_NULL_HANDLE) {
        vkFreeMemory(device, memory, nullptr);
        memory = VK_NULL_HANDLE;
    }
    size = 0;
}

VkDeviceAddress MortisBuffer::address(VkDevice device) const noexcept
{
    if (buffer == VK_NULL_HANDLE) {
        return 0;
    }
    VkBufferDeviceAddressInfo info{};
    info.sType = VK_STRUCTURE_TYPE_BUFFER_DEVICE_ADDRESS_INFO;
    info.buffer = buffer;
    return vkGetBufferDeviceAddress(device, &info);
}

bool createBuffer(VkPhysicalDevice physical, VkDevice device, VkDeviceSize size,
                  VkBufferUsageFlags usage, VkMemoryPropertyFlags properties,
                  MortisBuffer& out, std::string& error)
{
    if (size == 0) {
        error = "buffer size is zero";
        return false;
    }

    VkBufferCreateInfo info{};
    info.sType = VK_STRUCTURE_TYPE_BUFFER_CREATE_INFO;
    info.size = size;
    info.usage = usage;
    info.sharingMode = VK_SHARING_MODE_EXCLUSIVE;
    if (vkCreateBuffer(device, &info, nullptr, &out.buffer) != VK_SUCCESS) {
        error = "vkCreateBuffer failed";
        return false;
    }

    VkMemoryRequirements requirements{};
    vkGetBufferMemoryRequirements(device, out.buffer, &requirements);

    VkMemoryAllocateFlagsInfo allocate_flags{};
    allocate_flags.sType = VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_FLAGS_INFO;
    allocate_flags.flags = VK_MEMORY_ALLOCATE_DEVICE_ADDRESS_BIT;

    VkMemoryAllocateInfo allocate{};
    allocate.sType = VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO;
    allocate.allocationSize = requirements.size;
    allocate.memoryTypeIndex =
        findMemoryType(physical, requirements.memoryTypeBits, properties);
    allocate.pNext =
        (usage & VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT) != 0
            ? &allocate_flags
            : nullptr;

    if (allocate.memoryTypeIndex == UINT32_MAX) {
        out.destroy(device);
        error = "no suitable memory type for buffer";
        return false;
    }
    if (vkAllocateMemory(device, &allocate, nullptr, &out.memory) != VK_SUCCESS) {
        out.destroy(device);
        error = "vkAllocateMemory failed for buffer";
        return false;
    }
    if (vkBindBufferMemory(device, out.buffer, out.memory, 0) != VK_SUCCESS) {
        out.destroy(device);
        error = "vkBindBufferMemory failed";
        return false;
    }
    out.size = size;
    return true;
}

bool createHostVisibleBuffer(VkPhysicalDevice physical, VkDevice device,
                             VkDeviceSize size, VkBufferUsageFlags usage,
                             MortisBuffer& out, std::string& error)
{
    if (!createBuffer(physical, device, size, usage,
                      VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT |
                          VK_MEMORY_PROPERTY_HOST_COHERENT_BIT,
                      out, error)) {
        return false;
    }
    if (vkMapMemory(device, out.memory, 0, size, 0, &out.mapped) != VK_SUCCESS) {
        out.destroy(device);
        error = "vkMapMemory failed";
        return false;
    }
    return true;
}

} // namespace tenon::mortis
