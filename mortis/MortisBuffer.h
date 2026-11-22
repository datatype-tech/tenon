#pragma once

#include <cstdint>
#include <string>

#include <vulkan/vulkan.h>

namespace tenon::mortis {

struct MortisBuffer {
    VkBuffer buffer = VK_NULL_HANDLE;
    VkDeviceMemory memory = VK_NULL_HANDLE;
    VkDeviceSize size = 0;
    void* mapped = nullptr;

    void destroy(VkDevice device) noexcept;
    VkDeviceAddress address(VkDevice device) const noexcept;
};

uint32_t findMemoryType(VkPhysicalDevice physical, uint32_t type_bits,
                        VkMemoryPropertyFlags properties);

bool createBuffer(VkPhysicalDevice physical, VkDevice device, VkDeviceSize size,
                  VkBufferUsageFlags usage, VkMemoryPropertyFlags properties,
                  MortisBuffer& out, std::string& error);

bool createHostVisibleBuffer(VkPhysicalDevice physical, VkDevice device,
                             VkDeviceSize size, VkBufferUsageFlags usage,
                             MortisBuffer& out, std::string& error);

} // namespace tenon::mortis
