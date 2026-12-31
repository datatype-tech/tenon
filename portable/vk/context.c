#include "gpu.h"
#ifdef TENON_COMPUTE
#include "context.h"
#include "live.h"
#include "display.h"
#include "../../native/assets/page_vulkan.h"
#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#else
#include <dlfcn.h>
#endif
Compute vk;

static PFN_vkGetInstanceProcAddr loader(void) {
#ifdef _WIN32
    vk.library = LoadLibraryExW(L"vulkan-1.dll", NULL, LOAD_LIBRARY_SEARCH_SYSTEM32);
    FARPROC symbol = vk.library ? GetProcAddress(vk.library, "vkGetInstanceProcAddr") : NULL;
    PFN_vkGetInstanceProcAddr query;
    _Static_assert(sizeof(query) == sizeof(symbol), "Windows Vulkan ABI");
    memcpy(&query, &symbol, sizeof(query));
    return query;
#else
    vk.library = dlopen("libvulkan.so.1", RTLD_LOCAL | RTLD_NOW);
    return vk.library ? (PFN_vkGetInstanceProcAddr)dlsym(vk.library, "vkGetInstanceProcAddr")
                      : NULL;
#endif
}

static bool start_status(VkResult status, const char* step, const char** extensions, uint32_t n) {
    if (status == VK_SUCCESS)
        return true;
    if (neural.active || port_vulkan_window) {
        fprintf(stderr, "Tenon Vulkan: %s failed (VkResult %d)\n", step, (int)status);
        if (status == VK_ERROR_EXTENSION_NOT_PRESENT)
            for (uint32_t i = 0; i < n; ++i)
                fprintf(stderr, "Tenon NGX: %s requested %s\n", step, extensions[i]);
    }
    return false;
}

static bool open_device(void) {
    PFN_vkGetInstanceProcAddr lookup = loader();
    if (!lookup && neural.active)
        fputs("Tenon NGX: Vulkan loader unavailable\n", stderr);
    if (!lookup || (neural.active && !live_load(lookup)))
        return false;
    PFN_vkCreateInstance create = (PFN_vkCreateInstance)lookup(NULL, "vkCreateInstance");
    VkApplicationInfo app = {.sType = VK_STRUCTURE_TYPE_APPLICATION_INFO,
                             .pApplicationName = "Tenon",
                             .apiVersion = VK_API_VERSION_1_1};
    VkInstanceCreateInfo info = {.sType = VK_STRUCTURE_TYPE_INSTANCE_CREATE_INFO,
                                 .pApplicationInfo = &app};
    const char* extensions[LIVE_NGX_EXTENSIONS + 8];
    info.ppEnabledExtensionNames = extensions;
    if (port_vulkan_window && !display_requirements(extensions, &info.enabledExtensionCount))
        return false;
    if (neural.active) {
        if (!live_extensions(&info.enabledExtensionCount, extensions))
            return false;
    }
    if (!create || !start_status(create(&info, NULL, &vk.instance), "vkCreateInstance", extensions,
                                 info.enabledExtensionCount))
        return false;
#define OPEN(name)                                                                                 \
    if (!(vk.name = (PFN_vk##name)lookup(vk.instance, "vk" #name)))                                \
        return false;
    INSTANCE_OPS(OPEN)
#undef OPEN
    if (port_vulkan_window && !display_surface(lookup))
        return false;
    if (!compute_choose()) {
        if (neural.active)
            fputs(
                "Tenon NGX: no Vulkan 1.1 device with required extensions, formats, queue and descriptor limits\n",
                stderr);
        return false;
    }
    if (neural.active) {
        VkPhysicalDeviceProperties device;
        vk.GetPhysicalDeviceProperties(vk.gpu, &device);
        fprintf(stderr, "Tenon NGX: selected %s (vendor=0x%04x, driver=%u)\n", device.deviceName,
                device.vendorID, device.driverVersion);
    }
    float priority = 1;
    VkDeviceQueueCreateInfo q = {.sType = VK_STRUCTURE_TYPE_DEVICE_QUEUE_CREATE_INFO,
                                 .queueFamilyIndex = vk.family,
                                 .queueCount = 1,
                                 .pQueuePriorities = &priority};
    VkDeviceCreateInfo ci = {.sType = VK_STRUCTURE_TYPE_DEVICE_CREATE_INFO,
                             .queueCreateInfoCount = 1,
                             .pQueueCreateInfos = &q};
    bool feedback = pipeline_feedback_available(vk.gpu, vk.EnumerateDeviceExtensionProperties);
    const char* extension = VK_EXT_PIPELINE_CREATION_FEEDBACK_EXTENSION_NAME;
    ci.ppEnabledExtensionNames = extensions;
    if (feedback)
        extensions[ci.enabledExtensionCount++] = extension;
    VkPhysicalDeviceFeatures features = {0};
    if (neural.active) {
        features.shaderStorageImageExtendedFormats = VK_TRUE;
        ci.pEnabledFeatures = &features;
        if (!live_extensions(&ci.enabledExtensionCount, extensions))
            return false;
    }
    VkResult status = display_device(&ci, extensions);
    if (!start_status(status, "vkCreateDevice", extensions, ci.enabledExtensionCount))
        return false;
#define OPEN(name)                                                                                 \
    if (!(vk.name = (PFN_vk##name)vk.GetDeviceProcAddr(vk.device, "vk" #name)))                    \
        return false;
    DEVICE_OPS(OPEN)
#undef OPEN
    vk.GetDeviceQueue(vk.device, vk.family, 0, &vk.queue);
    vk.GetPhysicalDeviceMemoryProperties(vk.gpu, &vk.memory);
    vk.heap_feedback = tv_has_budget(vk.gpu, vk.EnumerateDeviceExtensionProperties);
    port_pressure.binding = vk.max_range;
    if (vk.heap_feedback)
        tv_query(&port_pressure, vk.gpu, UINT32_MAX, vk.GetPhysicalDeviceMemoryProperties2);
    VkPhysicalDeviceProperties properties;
    vk.GetPhysicalDeviceProperties(vk.gpu, &properties);
    PipelineApi api = {vk.CreatePipelineCache, vk.DestroyPipelineCache, vk.GetPipelineCacheData};
    pipeline_cache_open(&vk.cache, api, vk.device, &properties, "player", feedback,
                        pipeline_digest(0, port_kernel, port_kernel_bytes));
    return compute_programs() && display_attach() && (!neural.active || live_start());
}

bool port_compute_start(bool require) {
    vk.strict = require;
    if (!open_device()) {
        port_compute_stop();
        return false;
    }
    VkPhysicalDeviceProperties p;
    vk.GetPhysicalDeviceProperties(vk.gpu, &p);
    printf("Tenon | Vulkan compute RT | %s\n", p.deviceName);
    printf("Tenon | Vulkan adapter | type=%u vendor=0x%04x device=0x%04x driver=%u\n",
           (unsigned)p.deviceType, p.vendorID, p.deviceID, p.driverVersion);
    return true;
}

void port_compute_stop(void) {
    VkDevice d = vk.device;
    if (d && vk.DeviceWaitIdle)
        vk.DeviceWaitIdle(d);
    display_close();
    live_stop();
    if (vk.timer)
        vk.DestroyQueryPool(d, vk.timer, NULL);
    pipeline_cache_close(&vk.cache);
    compute_free_buffers();
    if (vk.done)
        vk.DestroyFence(d, vk.done, NULL);
    if (vk.commands)
        vk.DestroyCommandPool(d, vk.commands, NULL);
    for (int i = 0; i < PROGRAMS; i++)
        if (vk.pipeline[i])
            vk.DestroyPipeline(d, vk.pipeline[i], NULL);
    if (vk.pool)
        vk.DestroyDescriptorPool(d, vk.pool, NULL);
    for (int i = 0; i < 2; i++) {
        if (vk.layout[i])
            vk.DestroyPipelineLayout(d, vk.layout[i], NULL);
        if (vk.bindings[i])
            vk.DestroyDescriptorSetLayout(d, vk.bindings[i], NULL);
    }
    if (d && vk.DestroyDevice)
        vk.DestroyDevice(d, NULL);
    if (vk.instance && vk.DestroyInstance)
        vk.DestroyInstance(vk.instance, NULL);
    if (vk.library) {
#ifdef _WIN32
        FreeLibrary(vk.library);
#else
        dlclose(vk.library);
#endif
    }
    port_pressure = (TvPressure){0};
    vk = (Compute){0};
}
#else
/** A CPU-only SDK may be built on a machine without Vulkan headers. */
bool port_compute_start(bool require) {
    (void)require;
    return false;
}
void port_compute_stop(void) {
}
int port_gpu_frame(const PortPacket* packet) {
    (void)packet;
    return -1;
}
#endif
