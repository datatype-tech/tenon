#ifdef TENON_COMPUTE
#include "display.h"
#include "monitor.h"
#include "live.h"
#include <string.h>
#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <vulkan/vulkan_win32.h>
#undef CreateSemaphore
HWND port_ime_window(Box2* area);
#endif

DisplayDriver display;

static void append(const char** names, uint32_t* count, const char* item) {
    for (uint32_t j = 0; j < *count; ++j)
        if (!strcmp(names[j], item))
            return;
    names[(*count)++] = item;
}

bool display_requirements(const char** names, uint32_t* count) {
#ifdef _WIN32
    append(names, count, VK_KHR_SURFACE_EXTENSION_NAME);
    append(names, count, VK_KHR_WIN32_SURFACE_EXTENSION_NAME);
#else
    unsigned n = 0;
    const char* const* required = port_window_extensions(&n);
    if (!required || !n || n > 8)
        return false;
    for (unsigned i = 0; i < n; ++i)
        append(names, count, required[i]);
#endif
    return true;
}

bool display_surface(PFN_vkGetInstanceProcAddr lookup) {
#define LOAD(name)                                                                                 \
    if (!(display.name = (PFN_vk##name)lookup(vk.instance, "vk" #name)))                           \
        return false;
    PORT_SURFACE_API(LOAD)
#undef LOAD
#ifdef _WIN32
    PFN_vkCreateWin32SurfaceKHR create =
        (PFN_vkCreateWin32SurfaceKHR)lookup(vk.instance, "vkCreateWin32SurfaceKHR");
    Box2 area;
    VkWin32SurfaceCreateInfoKHR info = {.sType = VK_STRUCTURE_TYPE_WIN32_SURFACE_CREATE_INFO_KHR,
                                        .hinstance = GetModuleHandleW(NULL),
                                        .hwnd = port_ime_window(&area)};
    return create && create(vk.instance, &info, NULL, &display.surface) == VK_SUCCESS;
#else
    return port_window_surface(vk.instance, &display.surface);
#endif
}

bool display_family(VkPhysicalDevice gpu, unsigned family) {
    if (!display.surface)
        return true;
    VkBool32 result = VK_FALSE;
    return display.GetPhysicalDeviceSurfaceSupportKHR(gpu, family, display.surface, &result) ==
               VK_SUCCESS &&
           result;
}

VkResult display_device(VkDeviceCreateInfo* info, const char** names) {
    if (!display.surface)
        return vk.CreateDevice(vk.gpu, info, NULL, &vk.device);
    uint32_t* count = &info->enabledExtensionCount;
    append(names, count, VK_KHR_SWAPCHAIN_EXTENSION_NAME);
    display.pacing.active = port_trace_path != NULL;
    if (display.supports_timing && display.pacing.active)
        append(names, count, VK_GOOGLE_DISPLAY_TIMING_EXTENSION_NAME);
    VkPhysicalDeviceTimelineSemaphoreFeatures timeline = {
        .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_TIMELINE_SEMAPHORE_FEATURES,
        .timelineSemaphore = VK_TRUE};
    VkPhysicalDevicePresentIdFeaturesKHR ids = {
        .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_PRESENT_ID_FEATURES_KHR,
        .pNext = &timeline,
        .presentId = VK_TRUE};
    if (display.revision) {
        append(names, count, VK_KHR_PRESENT_ID_EXTENSION_NAME);
        append(names, count, VK_KHR_TIMELINE_SEMAPHORE_EXTENSION_NAME);
        append(names, count, VK_NV_LOW_LATENCY_2_EXTENSION_NAME);
        display.boost = neural.latency == 3;
        timeline.pNext = (void*)info->pNext;
        info->pNext = &ids;
    } else if (neural.explicit_latency) {
        fputs("Tenon: Reflex requires VK_NV_low_latency2, present IDs and timeline semaphores\n",
              stderr);
        return VK_ERROR_FEATURE_NOT_PRESENT;
    }
    return vk.CreateDevice(vk.gpu, info, NULL, &vk.device);
}

bool display_attach(void) {
    if (!display.surface)
        return true;
#define LOAD(name)                                                                                 \
    if (!(display.name = (PFN_vk##name)vk.GetDeviceProcAddr(vk.device, "vk" #name)))               \
        return false;
    PORT_CHAIN_API(LOAD)
    if (display.supports_timing && display.pacing.active)
        display.pacing.query = (PFN_vkGetPastPresentationTimingGOOGLE)vk.GetDeviceProcAddr(
            vk.device, "vkGetPastPresentationTimingGOOGLE");
    if (display.revision) {
        PORT_LATENCY_API(LOAD)
        display.wait = (PFN_vkWaitSemaphores)vk.GetDeviceProcAddr(vk.device, "vkWaitSemaphoresKHR");
        VkSemaphoreTypeCreateInfo type = {.sType = VK_STRUCTURE_TYPE_SEMAPHORE_TYPE_CREATE_INFO,
                                          .semaphoreType = VK_SEMAPHORE_TYPE_TIMELINE};
        VkSemaphoreCreateInfo sem = {.sType = VK_STRUCTURE_TYPE_SEMAPHORE_CREATE_INFO,
                                     .pNext = &type};
        if (!display.wait ||
            display.CreateSemaphore(vk.device, &sem, NULL, &display.clock) != VK_SUCCESS)
            return false;
    }
#undef LOAD
    printf("Tenon | Vulkan swapchain | Reflex %s | revision %u\n",
           !display.revision ? "off"
           : display.boost   ? "boost"
                             : "on",
           display.revision);
    return display_resize();
}

void display_close(void) {
    if (!display.surface)
        return;
    display_discard();
    live_free_image(&display.input, &display.memory);
    storage_release(&display.staging);
    if (display.clock)
        display.DestroySemaphore(vk.device, display.clock, NULL);
    display.DestroySurfaceKHR(vk.instance, display.surface, NULL);
    display = (DisplayDriver){0};
}
#endif
