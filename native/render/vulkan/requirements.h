#ifndef TENON_VULKAN_REQUIREMENTS_H
#define TENON_VULKAN_REQUIREMENTS_H
#include <vulkan/vulkan_core.h>
#include <stdbool.h>
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef struct {
    VkExtensionProperties* items;
    uint32_t count;
} TvExtensions;

/** Return a stable snapshot of the GPUs, retrying if the list grows during enumeration.
 * @param devices Pass NULL for a count, or release the resulting snapshot with free().
 * @return Device count, or -1 on a loader or allocation error.
 */
static inline int tv_devices(VkInstance instance, PFN_vkEnumeratePhysicalDevices enumerate,
                             VkPhysicalDevice** devices) {
    if (devices)
        *devices = NULL;
    for (unsigned attempt = 0; attempt < 3; ++attempt) {
        uint32_t count = 0;
        if (enumerate(instance, &count, NULL) != VK_SUCCESS || count > INT_MAX)
            return -1;
        if (!devices || !count)
            return (int)count;
        VkPhysicalDevice* snapshot = calloc(count, sizeof(*snapshot));
        if (!snapshot)
            return -1;
        uint32_t written = count;
        VkResult status = enumerate(instance, &written, snapshot);
        if (status == VK_SUCCESS && written <= count) {
            *devices = snapshot;
            return (int)written;
        }
        free(snapshot);
        if (status != VK_INCOMPLETE)
            return -1;
    }
    return -1;
}

/** Collect one device's advertised extensions. A hot-plug can change the second call's count.
 * @param out Caller releases the returned items with free().
 */
static inline bool tv_extensions(TvExtensions* out, VkPhysicalDevice gpu,
                                 PFN_vkEnumerateDeviceExtensionProperties list) {
    *out = (TvExtensions){0};
    for (unsigned attempt = 0; attempt < 3; ++attempt) {
        uint32_t count = 0;
        if (list(gpu, NULL, &count, NULL) != VK_SUCCESS)
            return false;
        if (!count)
            return true;
        VkExtensionProperties* items = calloc(count, sizeof(*items));
        if (!items)
            return false;
        uint32_t written = count;
        VkResult status = list(gpu, NULL, &written, items);
        if (status == VK_SUCCESS && written <= count) {
            *out = (TvExtensions){items, written};
            return true;
        }
        free(items);
        if (status != VK_INCOMPLETE)
            return false;
    }
    return false;
}

static inline unsigned tv_version(const TvExtensions* available, const char* name) {
    for (uint32_t i = 0; i < available->count; ++i)
        if (!strncmp(available->items[i].extensionName, name, VK_MAX_EXTENSION_NAME_SIZE))
            return available->items[i].specVersion;
    return 0;
}

/** Return all missing names in one diagnostic pass so the next GPU can still be selected. */
static inline bool tv_required(const TvExtensions* available, const char* device,
                               const char* const* names, uint32_t count) {
    bool ok = true;
    for (uint32_t i = 0; i < count; i++) {
        if (tv_version(available, names[i]))
            continue;
        if (device)
            fprintf(stderr, "Tenon Vulkan: %s missing device extension %s\n", device, names[i]);
        ok = false;
    }
    return ok;
}

static inline bool tv_format(VkPhysicalDevice gpu, PFN_vkGetPhysicalDeviceFormatProperties get,
                             VkFormat format, VkFormatFeatureFlags required) {
    VkFormatProperties props = {0};
    get(gpu, format, &props);
    return (props.optimalTilingFeatures & required) == required;
}
#endif
