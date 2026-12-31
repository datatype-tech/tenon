#include "present.h"
#include "requirements.h"
#include <stdlib.h>
#include <string.h>

static const char* const rt_extensions[] = {
    VK_KHR_ACCELERATION_STRUCTURE_EXTENSION_NAME,
    VK_KHR_RAY_TRACING_PIPELINE_EXTENSION_NAME,
    VK_KHR_DEFERRED_HOST_OPERATIONS_EXTENSION_NAME,
};
enum { rt_count = sizeof(rt_extensions) / sizeof(rt_extensions[0]) };

static int supports(VkPhysicalDevice gpu, const char* const* names, uint32_t count, bool report) {
    TvExtensions available;
    if (!tv_extensions(&available, gpu, vkEnumerateDeviceExtensionProperties))
        return -1;
    VkPhysicalDeviceProperties device;
    if (report)
        vkGetPhysicalDeviceProperties(gpu, &device);
    bool ok = tv_required(&available, report ? device.deviceName : NULL, names, count);
    free(available.items);
    return ok;
}

static int create_device(Device* out, VkPhysicalDevice gpu, const void* features) {
    uint32_t count = 0;
    vkGetPhysicalDeviceQueueFamilyProperties(gpu, &count, NULL);
    VkQueueFamilyProperties* queues = calloc(count, sizeof(*queues));
    if (!queues)
        return -1;
    vkGetPhysicalDeviceQueueFamilyProperties(gpu, &count, queues);
    uint32_t family = 0;
    VkQueueFlags need = VK_QUEUE_COMPUTE_BIT;
    if (out->surface)
        need |= VK_QUEUE_GRAPHICS_BIT;
    while (family < count &&
           (!queues[family].queueCount || (queues[family].queueFlags & need) != need ||
            !present_family(out, gpu, family)))
        ++family;
    if (family < count)
        out->timestamp_bits = queues[family].timestampValidBits;
    free(queues);
    if (family == count)
        return 0;

    VkPhysicalDeviceFeatures available;
    vkGetPhysicalDeviceFeatures(gpu, &available);
    VkPhysicalDeviceFeatures optional = {.pipelineStatisticsQuery =
                                             available.pipelineStatisticsQuery};
    out->statistics = optional.pipelineStatisticsQuery == VK_TRUE;
    const float priority = 1.0f;
    VkDeviceQueueCreateInfo queue = {.sType = VK_STRUCTURE_TYPE_DEVICE_QUEUE_CREATE_INFO,
                                     .queueFamilyIndex = family,
                                     .queueCount = 1,
                                     .pQueuePriorities = &priority};
    VkDeviceCreateInfo settings = {.sType = VK_STRUCTURE_TYPE_DEVICE_CREATE_INFO,
                                   .pNext = features,
                                   .pEnabledFeatures = &optional,
                                   .queueCreateInfoCount = 1,
                                   .pQueueCreateInfos = &queue,
                                   .enabledExtensionCount = features ? rt_count : 0,
                                   .ppEnabledExtensionNames = features ? rt_extensions : NULL};
    const char* extensions[MAX_REQUIRED_EXTENSIONS];
    for (uint32_t i = 0; i < settings.enabledExtensionCount; ++i)
        extensions[i] = rt_extensions[i];
#ifdef TENON_NGX
    NgxNames storage;
    if (out->dlss) {
        if (!ngx_extensions(out, gpu, extensions, &settings.enabledExtensionCount, storage))
            return 0;
        int supported = supports(gpu, extensions, settings.enabledExtensionCount, true);
        if (supported != 1)
            return supported;
        settings.ppEnabledExtensionNames = extensions;
    }
#endif
    /** Keep room for presentation and latency extensions. Failure to enumerate feedback
     * is non-fatal and never changes backend selection. */
    out->creation_feedback = false;
    const char* name = VK_EXT_PIPELINE_CREATION_FEEDBACK_EXTENSION_NAME;
    for (uint32_t i = 0; i < settings.enabledExtensionCount; ++i)
        out->creation_feedback |= strcmp(extensions[i], name) == 0;
    if (!out->creation_feedback && settings.enabledExtensionCount + 4 < MAX_REQUIRED_EXTENSIONS &&
        pipeline_feedback_available(gpu, vkEnumerateDeviceExtensionProperties)) {
        extensions[settings.enabledExtensionCount++] = name;
        settings.ppEnabledExtensionNames = extensions;
        out->creation_feedback = true;
    }
    if (out->surface) {
        int status = present_device(out, gpu, &settings, extensions);
        if (status != 1)
            return status;
    } else if (!VK_OK(vkCreateDevice(gpu, &settings, NULL, &out->device)))
        return -1;
    out->gpu = gpu;
    out->family = family;
    vkGetDeviceQueue(out->device, family, 0, &out->queue);
    vkGetPhysicalDeviceMemoryProperties(gpu, &out->memory);
    out->compute = !features;
    return 1;
}

/** Vulkan 1.2 supplies buffer device address and SPIR-V 1.4 in core. */
int bind_ray_tracing(Device* out, VkPhysicalDevice gpu) {
    int available = supports(gpu, rt_extensions, rt_count, false);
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

    /** Enable only the three queried features required for KHR tracing. */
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
    present_release_surface(d);
    if (d->instance)
        vkDestroyInstance(d->instance, NULL);
#ifdef TENON_NGX_MODULE
    ngx_module_unload(d);
#endif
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
