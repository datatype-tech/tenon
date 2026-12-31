#ifdef TENON_COMPUTE
#include "live.h"
#include "display.h"
#include "../../native/render/vulkan/requirements.h"

static bool formats(VkPhysicalDevice gpu, const char* name) {
    const VkFormatFeatureFlags sample = VK_FORMAT_FEATURE_SAMPLED_IMAGE_BIT;
    const VkFormatFeatureFlags image = sample | VK_FORMAT_FEATURE_STORAGE_IMAGE_BIT;
    const VkFormatFeatureFlags blit =
        VK_FORMAT_FEATURE_BLIT_SRC_BIT | VK_FORMAT_FEATURE_SAMPLED_IMAGE_FILTER_LINEAR_BIT;
    const VkFormat color = VK_FORMAT_R8G8B8A8_UNORM;
    PFN_vkGetPhysicalDeviceFormatProperties get = vk.GetPhysicalDeviceFormatProperties;
    if (display.surface && !tv_format(gpu, get, VK_FORMAT_B8G8R8A8_UNORM, sample | blit))
        return false;
    if (!neural.active)
        return true;
    if (tv_format(gpu, get, VK_FORMAT_R16G16B16A16_SFLOAT, image) &&
        tv_format(gpu, get, VK_FORMAT_R32_SFLOAT, image) &&
        tv_format(gpu, get, VK_FORMAT_R32G32_SFLOAT, image) &&
        (!neural.generation || tv_format(gpu, get, color, image | (display.surface ? blit : 0))))
        return true;
    fprintf(stderr, "Tenon NGX: %s lacks required reconstruction image formats\n", name);
    return false;
}

/** Vulkan 1.1 requires explicit timeline support. Extension names alone do not enable features. */
static unsigned latency(VkPhysicalDevice gpu, const TvExtensions* available) {
    if (!display.surface || neural.latency == 1)
        return 0;
    unsigned version = tv_version(available, VK_NV_LOW_LATENCY_2_EXTENSION_NAME);
    if (!version || !tv_version(available, VK_KHR_PRESENT_ID_EXTENSION_NAME) ||
        !tv_version(available, VK_KHR_TIMELINE_SEMAPHORE_EXTENSION_NAME))
        return 0;
    VkPhysicalDeviceTimelineSemaphoreFeatures timeline = {
        .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_TIMELINE_SEMAPHORE_FEATURES};
    VkPhysicalDevicePresentIdFeaturesKHR ids = {
        .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_PRESENT_ID_FEATURES_KHR, .pNext = &timeline};
    VkPhysicalDeviceFeatures2 features = {.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_FEATURES_2,
                                          .pNext = &ids};
    display.GetPhysicalDeviceFeatures2(gpu, &features);
    return timeline.timelineSemaphore && ids.presentId ? version : 0;
}

static bool required(VkPhysicalDevice gpu, const char* device, LiveExtensions* out,
                     unsigned* revision, bool* timing) {
    *revision = 0;
    *timing = false;
    if (!display.surface && !neural.active)
        return true;
    if (!formats(gpu, device) || (neural.active && !live_query(gpu, out)))
        return false;
    TvExtensions available;
    if (!tv_extensions(&available, gpu, vk.EnumerateDeviceExtensionProperties))
        return false;
    const char* names[LIVE_NGX_EXTENSIONS + 1];
    unsigned count = 0;
    if (display.surface)
        names[count++] = VK_KHR_SWAPCHAIN_EXTENSION_NAME;
    if (neural.active)
        for (uint32_t i = 0; i < out->count; i++)
            names[count++] = out->names[i];
    bool ok = tv_required(&available, device, names, count);
    if (ok) {
        *revision = latency(gpu, &available);
        *timing = tv_version(&available, VK_GOOGLE_DISPLAY_TIMING_EXTENSION_NAME) != 0;
        if (display.surface && neural.explicit_latency && !*revision) {
            fprintf(stderr,
                    "Tenon: %s lacks VK_NV_low_latency2, present IDs or timeline semaphores\n",
                    device);
            ok = false;
        }
    }
    free(available.items);
    return ok;
}

/** Optional reconstruction writes color, motion, depth, a particle mask
 * and up to four additional guides in the primary trace dispatch. */
static bool can_reconstruct(VkPhysicalDevice gpu, const VkPhysicalDeviceLimits* limits) {
    VkPhysicalDeviceFeatures features;
    vk.GetPhysicalDeviceFeatures(gpu, &features);
    const unsigned planes = neural.rr ? 8 : 4;
    return features.shaderStorageImageExtendedFormats && limits->maxBoundDescriptorSets >= 2 &&
           limits->maxPerStageDescriptorStorageImages >= planes &&
           limits->maxDescriptorSetStorageImages >= planes &&
           limits->maxPerStageDescriptorStorageBuffers >= GPU_BUFFERS + 1 &&
           limits->maxDescriptorSetStorageBuffers >= GPU_BUFFERS + 1 &&
           limits->maxPerStageResources >= GPU_BUFFERS + planes + 3;
}

bool compute_choose(void) {
    vk.gpu = VK_NULL_HANDLE;
    display.revision = 0;
    live.extensions.count = 0;
    VkPhysicalDevice* devices = NULL;
    int n = tv_devices(vk.instance, vk.EnumeratePhysicalDevices, &devices);
    int best = 0;
    for (int i = 0; i < n; i++) {
        VkPhysicalDeviceProperties p;
        vk.GetPhysicalDeviceProperties(devices[i], &p);
        if (p.apiVersion < VK_API_VERSION_1_1 ||
            p.limits.maxPerStageDescriptorStorageBuffers < GPU_BUFFERS ||
            p.limits.maxDescriptorSetStorageBuffers < GPU_BUFFERS)
            continue;
        if (neural.active && !can_reconstruct(devices[i], &p.limits))
            continue;
        int score = p.deviceType == VK_PHYSICAL_DEVICE_TYPE_DISCRETE_GPU     ? 4
                    : p.deviceType == VK_PHYSICAL_DEVICE_TYPE_INTEGRATED_GPU ? 3
                    : p.deviceType == VK_PHYSICAL_DEVICE_TYPE_CPU            ? (int)vk.strict
                                                                             : 2;
        if ((neural.active || neural.latency > 1) && p.vendorID == 0x10de)
            score += 5;
        if (score <= best)
            continue;
        LiveExtensions extensions = {0};
        unsigned revision;
        bool timing;
        if (!required(devices[i], p.deviceName, &extensions, &revision, &timing))
            continue;
        uint32_t count = 0;
        vk.GetPhysicalDeviceQueueFamilyProperties(devices[i], &count, NULL);
        VkQueueFamilyProperties* props = calloc(count, sizeof(*props));
        if (!props)
            continue;
        vk.GetPhysicalDeviceQueueFamilyProperties(devices[i], &count, props);
        for (uint32_t q = 0; q < count; q++) {
            if ((neural.active || port_vulkan_window) &&
                !(props[q].queueFlags & VK_QUEUE_GRAPHICS_BIT))
                continue;
            if (props[q].queueCount && (props[q].queueFlags & VK_QUEUE_COMPUTE_BIT) &&
                display_family(devices[i], q)) {
                display.revision = revision;
                display.supports_timing = timing;
                if (neural.active) {
                    live.extensions.count = extensions.count;
                    memcpy(live.extensions.names, extensions.names,
                           extensions.count * sizeof(extensions.names[0]));
                }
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
#endif
