#include "device.h"
#include <stdlib.h>
#include <string.h>

static const char* const rt_extensions[] = {
    VK_KHR_ACCELERATION_STRUCTURE_EXTENSION_NAME,
    VK_KHR_RAY_TRACING_PIPELINE_EXTENSION_NAME,
    VK_KHR_DEFERRED_HOST_OPERATIONS_EXTENSION_NAME,
};
enum { rt_count = sizeof(rt_extensions) / sizeof(rt_extensions[0]) };

static int has_extensions(VkPhysicalDevice gpu) {
    uint32_t count = 0;
    if (vkEnumerateDeviceExtensionProperties(gpu, NULL, &count, NULL) != VK_SUCCESS)
        return -1;
    if (count < rt_count)
        return 0;
    VkExtensionProperties* properties = calloc(count, sizeof(*properties));
    if (!properties)
        return -1;
    int result = -1;
    if (vkEnumerateDeviceExtensionProperties(gpu, NULL, &count, properties) == VK_SUCCESS) {
        result = 1;
        for (int i = 0; i < rt_count; ++i) {
            uint32_t n = 0;
            while (n < count && strcmp(properties[n].extensionName, rt_extensions[i]) != 0)
                ++n;
            if (n == count) {
                result = 0;
                break;
            }
        }
    }
    free(properties);
    return result;
}

static int create_device(Device* out, VkPhysicalDevice gpu, const void* features) {
    uint32_t count = 0;
    vkGetPhysicalDeviceQueueFamilyProperties(gpu, &count, NULL);
    VkQueueFamilyProperties* queues = calloc(count, sizeof(*queues));
    if (!queues)
        return -1;
    vkGetPhysicalDeviceQueueFamilyProperties(gpu, &count, queues);
    uint32_t family = 0;
    while (family < count && !(queues[family].queueFlags & VK_QUEUE_COMPUTE_BIT))
        ++family;
    free(queues);
    if (family == count)
        return 0;

    const float priority = 1.0f;
    VkDeviceQueueCreateInfo queue = {.sType = VK_STRUCTURE_TYPE_DEVICE_QUEUE_CREATE_INFO,
                                     .queueFamilyIndex = family,
                                     .queueCount = 1,
                                     .pQueuePriorities = &priority};
    VkDeviceCreateInfo settings = {.sType = VK_STRUCTURE_TYPE_DEVICE_CREATE_INFO,
                                   .pNext = features,
                                   .queueCreateInfoCount = 1,
                                   .pQueueCreateInfos = &queue,
                                   .enabledExtensionCount = features ? rt_count : 0,
                                   .ppEnabledExtensionNames = features ? rt_extensions : NULL};
#ifdef TENON_NGX
    const char* extensions[MAX_REQUIRED_EXTENSIONS];
    if (out->dlss) {
        for (uint32_t i = 0; i < settings.enabledExtensionCount; ++i)
            extensions[i] = rt_extensions[i];
        if (!ngx_extensions(out->instance, gpu, extensions, &settings.enabledExtensionCount))
            return 0;
        settings.ppEnabledExtensionNames = extensions;
    }
#endif
    if (!VK_OK(vkCreateDevice(gpu, &settings, NULL, &out->device)))
        return -1;
    out->gpu = gpu;
    out->family = family;
    vkGetDeviceQueue(out->device, family, 0, &out->queue);
    vkGetPhysicalDeviceMemoryProperties(gpu, &out->memory);
    out->compute = !features;
    return 1;
}

/* Vulkan 1.2 supplies buffer device address and SPIR-V 1.4 in core. */
int bind_ray_tracing(Device* out, VkPhysicalDevice gpu) {
    int available = has_extensions(gpu);
    if (available != 1)
        return available;
    VkPhysicalDeviceRayTracingPipelineFeaturesKHR pipeline = {
        .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_RAY_TRACING_PIPELINE_FEATURES_KHR};
    VkPhysicalDeviceAccelerationStructureFeaturesKHR acceleration = {
        .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_ACCELERATION_STRUCTURE_FEATURES_KHR,
        .pNext = &pipeline};
    VkPhysicalDeviceBufferDeviceAddressFeatures address = {
        .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_BUFFER_DEVICE_ADDRESS_FEATURES,
        .pNext = &acceleration};
    VkPhysicalDeviceFeatures2 features = {.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_FEATURES_2,
                                          .pNext = &address};
    vkGetPhysicalDeviceFeatures2(gpu, &features);
    if (!address.bufferDeviceAddress || !acceleration.accelerationStructure ||
        !pipeline.rayTracingPipeline)
        return 0;

    /* Enable only the three queried features required for KHR tracing. */
    pipeline = (VkPhysicalDeviceRayTracingPipelineFeaturesKHR){
        .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_RAY_TRACING_PIPELINE_FEATURES_KHR,
        .rayTracingPipeline = VK_TRUE};
    acceleration = (VkPhysicalDeviceAccelerationStructureFeaturesKHR){
        .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_ACCELERATION_STRUCTURE_FEATURES_KHR,
        .pNext = &pipeline,
        .accelerationStructure = VK_TRUE};
    address = (VkPhysicalDeviceBufferDeviceAddressFeatures){
        .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_BUFFER_DEVICE_ADDRESS_FEATURES,
        .pNext = &acceleration,
        .bufferDeviceAddress = VK_TRUE};

    int result = create_device(out, gpu, &address);
    if (result != 1)
        return result;
#define LOAD(name)                                                                                 \
    out->name = (PFN_##name)vkGetDeviceProcAddr(out->device, #name);                               \
    if (!out->name) {                                                                              \
        fprintf(stderr, "Tenon Vulkan: missing %s\n", #name);                                      \
        vkDestroyDevice(out->device, NULL);                                                        \
        out->device = VK_NULL_HANDLE;                                                              \
        return -1;                                                                                 \
    }
    RT_FUNCTIONS(LOAD)
#undef LOAD
    out->accel.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_ACCELERATION_STRUCTURE_PROPERTIES_KHR;
    out->rt.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_RAY_TRACING_PIPELINE_PROPERTIES_KHR;
    out->rt.pNext = &out->accel;
    VkPhysicalDeviceProperties2 caps = {.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_PROPERTIES_2,
                                        .pNext = &out->rt};
    vkGetPhysicalDeviceProperties2(gpu, &caps);
    out->properties = caps.properties;
    return 1;
}

void rt_device_close(Device* d) {
    if (d->device)
        vkDestroyDevice(d->device, NULL);
    if (d->instance)
        vkDestroyInstance(d->instance, NULL);
    *d = (Device){0};
}

int bind_compute(Device* out, VkPhysicalDevice gpu) {
    VkPhysicalDeviceProperties props;
    vkGetPhysicalDeviceProperties(gpu, &props);
    if (props.apiVersion < VK_API_VERSION_1_2 ||
        props.limits.maxPerStageDescriptorStorageBuffers < 6 ||
        props.limits.maxDescriptorSetStorageBuffers < 6)
        return 0;
    out->properties = props;
    return create_device(out, gpu, NULL);
}
