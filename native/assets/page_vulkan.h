#ifndef TENON_PAGE_VULKAN_H
#define TENON_PAGE_VULKAN_H
#include "page_pressure.h"
#include <stdbool.h>
#include <stdlib.h>
#include <string.h>

/** Both Vulkan loaders request at least 1.1. Physical-device queries need
 * advertised support, but no extension commands on the logical device. */
static inline bool tv_has_budget(VkPhysicalDevice gpu,
                                 PFN_vkEnumerateDeviceExtensionProperties list) {
    uint32_t n = 0;
    if (!list || list(gpu, NULL, &n, NULL) != VK_SUCCESS || !n)
        return false;
    VkExtensionProperties* entries = calloc(n, sizeof(*entries));
    if (!entries)
        return false;
    bool found = false;
    if (list(gpu, NULL, &n, entries) == VK_SUCCESS) {
        for (uint32_t i = 0; i < n; ++i)
            if (!strcmp(entries[i].extensionName, VK_EXT_MEMORY_BUDGET_EXTENSION_NAME))
                found = true;
    }
    free(entries);
    return found;
}

static inline void tv_query(TvPressure* p, VkPhysicalDevice gpu, uint32_t heap,
                            PFN_vkGetPhysicalDeviceMemoryProperties2 read) {
    VkPhysicalDeviceMemoryBudgetPropertiesEXT budget = {
        .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_MEMORY_BUDGET_PROPERTIES_EXT};
    VkPhysicalDeviceMemoryProperties2 props = {
        .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_MEMORY_PROPERTIES_2, .pNext = &budget};
    read(gpu, &props);
    /** Before allocating vertices, start with the largest device-local heap.
     * Subsequent samples use the heap selected for the actual vertex buffer. */
    if (heap >= props.memoryProperties.memoryHeapCount) {
        uint64_t largest = 0;
        for (uint32_t i = 0; i < props.memoryProperties.memoryHeapCount; ++i) {
            VkMemoryHeap h = props.memoryProperties.memoryHeaps[i];
            if ((h.flags & VK_MEMORY_HEAP_DEVICE_LOCAL_BIT) && h.size > largest) {
                largest = h.size;
                heap = i;
            }
        }
    }
    if (heap < props.memoryProperties.memoryHeapCount) {
        p->budget = budget.heapBudget[heap];
        p->usage = budget.heapUsage[heap];
    }
}
#endif
