#include "present_internal.h"
#include <SDL3/SDL_vulkan.h>
#include <stdlib.h>
#include <string.h>

static bool append(const char** names, uint32_t* count, const char* name) {
    for (uint32_t i = 0; i < *count; ++i)
        if (!strcmp(names[i], name))
            return true;
    if (*count >= MAX_REQUIRED_EXTENSIONS)
        return false;
    names[(*count)++] = name;
    return true;
}

bool present_extensions(const char** names, uint32_t* count) {
    uint32_t n = 0;
    const char* const* required = SDL_Vulkan_GetInstanceExtensions(&n);
    if (!required || !n)
        return false;
    for (uint32_t i = 0; i < n; ++i)
        if (!append(names, count, required[i]))
            return false;
    return true;
}

bool present_surface(Device* d) {
    return SDL_Vulkan_CreateSurface(display_window.window, d->instance, NULL, &d->surface);
}

void present_release_surface(Device* d) {
    if (d->surface)
        SDL_Vulkan_DestroySurface(d->instance, d->surface, NULL);
    d->surface = VK_NULL_HANDLE;
}

bool present_family(const Device* d, VkPhysicalDevice gpu, uint32_t family) {
    if (!d->surface)
        return true;
    VkBool32 support = VK_FALSE;
    return VK_OK(vkGetPhysicalDeviceSurfaceSupportKHR(gpu, family, d->surface, &support)) &&
           support;
}

static bool extensions(VkPhysicalDevice gpu, unsigned* latency, bool* timing) {
    uint32_t count = 0;
    if (!VK_OK(vkEnumerateDeviceExtensionProperties(gpu, NULL, &count, NULL)) || !count)
        return false;
    VkExtensionProperties* props = calloc(count, sizeof(*props));
    if (!props)
        return false;
    bool swapchain = false, ids = false;
    unsigned low = 0;
    if (VK_OK(vkEnumerateDeviceExtensionProperties(gpu, NULL, &count, props))) {
        for (uint32_t i = 0; i < count; ++i) {
            const char* name = props[i].extensionName;
            *timing |= !strcmp(name, VK_GOOGLE_DISPLAY_TIMING_EXTENSION_NAME);
            swapchain |= !strcmp(name, VK_KHR_SWAPCHAIN_EXTENSION_NAME);
            ids |= !strcmp(name, VK_KHR_PRESENT_ID_EXTENSION_NAME);
            if (!strcmp(name, VK_NV_LOW_LATENCY_2_EXTENSION_NAME))
                low = props[i].specVersion;
        }
    }
    free(props);
    *latency = ids ? low : 0;
    return swapchain;
}

/** Require vendor extensions only for explicit low-latency requests. Mode 3 is automatic. */
int present_device(Device* d, VkPhysicalDevice gpu, VkDeviceCreateInfo* info, const char** names) {
    uint32_t* count = &info->enabledExtensionCount;
    unsigned available = 0;
    bool timing = false;
    unsigned requested = display_window.latency;
    if (!extensions(gpu, &available, &timing) ||
        !append(names, count, VK_KHR_SWAPCHAIN_EXTENSION_NAME))
        return 0;
    VkPhysicalDeviceTimelineSemaphoreFeatures timeline = {
        .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_TIMELINE_SEMAPHORE_FEATURES};
    VkPhysicalDevicePresentIdFeaturesKHR ids = {
        .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_PRESENT_ID_FEATURES_KHR, .pNext = &timeline};
    if (requested && available) {
        VkPhysicalDeviceFeatures2 features = {.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_FEATURES_2,
                                              .pNext = &ids};
        vkGetPhysicalDeviceFeatures2(gpu, &features);
        if (!ids.presentId || !timeline.timelineSemaphore)
            available = 0;
    }
    if (requested && !available && requested != 3) {
        fprintf(stderr, "Tenon: VK_NV_low_latency2 and present IDs unavailable\n");
        return 0;
    }
    d->latency = d->latency_version = 0;
    if (requested && available) {
        if (!append(names, count, VK_KHR_PRESENT_ID_EXTENSION_NAME) ||
            !append(names, count, VK_NV_LOW_LATENCY_2_EXTENSION_NAME))
            return 0;
        d->latency = requested == 2 ? 2 : 1;
        d->latency_version = available;
        timeline.pNext = (void*)info->pNext;
        info->pNext = &ids;
    }
    bool query = timing && append(names, count, VK_GOOGLE_DISPLAY_TIMING_EXTENSION_NAME);
    info->ppEnabledExtensionNames = names;
    if (!VK_OK(vkCreateDevice(gpu, info, NULL, &d->device)))
        return -1;
    display_window.pacing.query = query
                                      ? (PFN_vkGetPastPresentationTimingGOOGLE)vkGetDeviceProcAddr(
                                            d->device, "vkGetPastPresentationTimingGOOGLE")
                                      : NULL;
    return 1;
}
