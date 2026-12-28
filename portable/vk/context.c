#include "gpu.h"
#ifdef TENON_COMPUTE
#include "context.h"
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
    return vk.library
               ? (PFN_vkGetInstanceProcAddr)GetProcAddress(vk.library, "vkGetInstanceProcAddr")
               : NULL;
#else
    vk.library = dlopen("libvulkan.so.1", RTLD_LOCAL | RTLD_NOW);
    return vk.library ? (PFN_vkGetInstanceProcAddr)dlsym(vk.library, "vkGetInstanceProcAddr")
                      : NULL;
#endif
}

static bool choose(void) {
    uint32_t n = 0;
    if (vk.EnumeratePhysicalDevices(vk.instance, &n, NULL) != VK_SUCCESS || !n)
        return false;
    VkPhysicalDevice* devices = calloc(n, sizeof(*devices));
    if (!devices)
        return false;
    if (vk.EnumeratePhysicalDevices(vk.instance, &n, devices) != VK_SUCCESS)
        n = 0;
    int best = 0;
    for (uint32_t i = 0; i < n; i++) {
        VkPhysicalDeviceProperties p;
        vk.GetPhysicalDeviceProperties(devices[i], &p);
        if (p.apiVersion < VK_API_VERSION_1_1 ||
            p.limits.maxPerStageDescriptorStorageBuffers < GPU_BUFFERS ||
            p.limits.maxDescriptorSetStorageBuffers < GPU_BUFFERS)
            continue;
        int score = p.deviceType == VK_PHYSICAL_DEVICE_TYPE_DISCRETE_GPU     ? 4
                    : p.deviceType == VK_PHYSICAL_DEVICE_TYPE_INTEGRATED_GPU ? 3
                    : p.deviceType == VK_PHYSICAL_DEVICE_TYPE_CPU            ? (int)vk.strict
                                                                             : 2;
        if (score <= best)
            continue;
        uint32_t count = 0;
        vk.GetPhysicalDeviceQueueFamilyProperties(devices[i], &count, NULL);
        VkQueueFamilyProperties* props = calloc(count, sizeof(*props));
        if (!props)
            continue;
        vk.GetPhysicalDeviceQueueFamilyProperties(devices[i], &count, props);
        for (uint32_t q = 0; q < count; q++) {
            if (props[q].queueFlags & VK_QUEUE_COMPUTE_BIT) {
                vk.family = q;
                vk.gpu = devices[i];
                vk.max_range = p.limits.maxStorageBufferRange;
                vk.ns_per_tick = p.limits.timestampPeriod;
                vk.valid_bits = props[q].timestampValidBits;
                best = score;
                break;
            }
        }
        free(props);
    }
    free(devices);
    return vk.gpu != VK_NULL_HANDLE;
}

static bool open_device(void) {
    PFN_vkGetInstanceProcAddr lookup = loader();
    if (!lookup)
        return false;
    PFN_vkCreateInstance create = (PFN_vkCreateInstance)lookup(NULL, "vkCreateInstance");
    VkApplicationInfo app = {.sType = VK_STRUCTURE_TYPE_APPLICATION_INFO,
                             .pApplicationName = "Tenon",
                             .apiVersion = VK_API_VERSION_1_1};
    VkInstanceCreateInfo info = {.sType = VK_STRUCTURE_TYPE_INSTANCE_CREATE_INFO,
                                 .pApplicationInfo = &app};
    if (!create || create(&info, NULL, &vk.instance) != VK_SUCCESS)
        return false;
#define OPEN(name)                                                                                 \
    if (!(vk.name = (PFN_vk##name)lookup(vk.instance, "vk" #name)))                                \
        return false;
    INSTANCE_OPS(OPEN)
#undef OPEN
    if (!choose())
        return false;
    float priority = 1;
    VkDeviceQueueCreateInfo q = {.sType = VK_STRUCTURE_TYPE_DEVICE_QUEUE_CREATE_INFO,
                                 .queueFamilyIndex = vk.family,
                                 .queueCount = 1,
                                 .pQueuePriorities = &priority};
    VkDeviceCreateInfo ci = {.sType = VK_STRUCTURE_TYPE_DEVICE_CREATE_INFO,
                             .queueCreateInfoCount = 1,
                             .pQueueCreateInfos = &q};
    if (vk.CreateDevice(vk.gpu, &ci, NULL, &vk.device) != VK_SUCCESS)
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
    return compute_programs();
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
    if (vk.timer)
        vk.DestroyQueryPool(d, vk.timer, NULL);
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
// A CPU-only SDK may be built on a machine without Vulkan headers.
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
