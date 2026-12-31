#include "api.h"
#include "render/vulkan/present.h"
#include "render/vulkan/requirements.h"
#include <stdlib.h>

int32_t tenon_vk_version(void) {
    uint32_t version;
    return vkEnumerateInstanceVersion(&version) == VK_SUCCESS ? (int32_t)version : -1;
}

static int enumerate(Device* d, VkPhysicalDevice** list) {
    VkApplicationInfo app = {.sType = VK_STRUCTURE_TYPE_APPLICATION_INFO,
                             .pApplicationName = "Tenon",
                             .apiVersion = VK_API_VERSION_1_2};
    VkInstanceCreateInfo info = {.sType = VK_STRUCTURE_TYPE_INSTANCE_CREATE_INFO,
                                 .pApplicationInfo = &app};
    const char* extensions[MAX_REQUIRED_EXTENSIONS];
    if (d->windowed && !present_extensions(extensions, &info.enabledExtensionCount))
        return 0;
#ifdef TENON_NGX
    NgxNames storage;
    if (d->dlss) {
        if (!ngx_extensions(d, NULL, extensions, &info.enabledExtensionCount, storage))
            return 0;
    }
#endif
    if (info.enabledExtensionCount)
        info.ppEnabledExtensionNames = extensions;
    VkResult status = vkCreateInstance(&info, NULL, &d->instance);
    if (status == VK_ERROR_INCOMPATIBLE_DRIVER)
        return 0;
    if (!VK_OK(status))
        return -1;
    if (d->windowed && !present_surface(d))
        return -1;
    return tv_devices(d->instance, vkEnumeratePhysicalDevices, list);
}

int rt_device_open(Device* out, int index, bool require_gpu, bool compute, unsigned dlss) {
    *out = (Device){.dlss = dlss, .windowed = present_requested()};
#ifdef TENON_NGX_MODULE
    if (dlss && !ngx_module_acquire(out))
        return 0;
#endif
    VkPhysicalDevice* list = NULL;
    int count = enumerate(out, &list);
    int result = count < 0 || index < -1 || index >= count ? -1 : 0;
    for (int rank = 0; rank < 3 && result != 1; ++rank) {
        for (int i = 0; i < count; ++i) {
            if (index != -1 && index != i)
                continue;
            VkPhysicalDeviceProperties p;
            vkGetPhysicalDeviceProperties(list[i], &p);
            if (p.apiVersion < VK_API_VERSION_1_2 || (dlss && p.vendorID != 0x10de))
                continue;
            int score = p.deviceType == VK_PHYSICAL_DEVICE_TYPE_DISCRETE_GPU     ? 0
                        : p.deviceType == VK_PHYSICAL_DEVICE_TYPE_INTEGRATED_GPU ? 1
                                                                                 : 2;
            if (rank != score || (require_gpu && score == 2))
                continue;
            int ready = compute ? bind_compute(out, list[i]) : bind_ray_tracing(out, list[i]);
            if (ready)
                result = ready;
            if (ready == 1)
                break;
        }
    }
    free(list);
    if (result != 1)
        rt_device_close(out);
    return result;
}

int32_t tenon_vk_device_count(void) {
    Device d = {0};
    int count = enumerate(&d, NULL);
    rt_device_close(&d);
    return count;
}

static const char* type_name(VkPhysicalDeviceType type) {
    switch (type) {
    case VK_PHYSICAL_DEVICE_TYPE_DISCRETE_GPU:
        return "discrete GPU";
    case VK_PHYSICAL_DEVICE_TYPE_INTEGRATED_GPU:
        return "integrated GPU";
    case VK_PHYSICAL_DEVICE_TYPE_VIRTUAL_GPU:
        return "virtual GPU";
    case VK_PHYSICAL_DEVICE_TYPE_CPU:
        return "software";
    default:
        return "other";
    }
}

int32_t tenon_vk_list_devices(void) {
    Device d = {0};
    VkPhysicalDevice* list = NULL;
    int count = enumerate(&d, &list);
    for (int i = 0; i < count; i++) {
        VkPhysicalDeviceProperties p;
        vkGetPhysicalDeviceProperties(list[i], &p);
        Device probe = {0};
        int result = p.apiVersion >= VK_API_VERSION_1_2 ? bind_ray_tracing(&probe, list[i]) : 0;
        rt_device_close(&probe);
        int compute = bind_compute(&probe, list[i]);
        printf("[%d] %s | vendor 0x%04x | %s | Vulkan %u.%u.%u | KHR RT %s | Compute %s\n", i,
               p.deviceName, p.vendorID, type_name(p.deviceType),
               VK_API_VERSION_MAJOR(p.apiVersion), VK_API_VERSION_MINOR(p.apiVersion),
               VK_API_VERSION_PATCH(p.apiVersion),
               result == 1   ? "yes"
               : result == 0 ? "no"
                             : "probe failed",
               compute == 1   ? "yes"
               : compute == 0 ? "no"
                              : "probe failed");
        rt_device_close(&probe);
    }
    free(list);
    rt_device_close(&d);
    return count;
}

static int property(int index, bool vendor) {
    Device d = {0};
    VkPhysicalDevice* devices = NULL;
    int count = enumerate(&d, &devices);
    int result = -1;
    if (index >= 0 && index < count) {
        VkPhysicalDeviceProperties props;
        vkGetPhysicalDeviceProperties(devices[index], &props);
        result = vendor ? (int)props.vendorID : (int)props.deviceType;
    }
    free(devices);
    rt_device_close(&d);
    return result;
}

int32_t tenon_vk_device_type(int32_t index) {
    return property(index, false);
}
int32_t tenon_vk_vendor(int32_t index) {
    return property(index, true);
}

int32_t tenon_vk_ray_tracing(int32_t index) {
    if (index < 0)
        return -1;
    Device d;
    int result = rt_device_open(&d, index, false, false, false);
    rt_device_close(&d);
    return result;
}
