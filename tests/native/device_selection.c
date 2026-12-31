#include "live.h"
#include "display.h"
#include <string.h>
#include <stdint.h>

Compute vk;
Live live;
DisplayDriver display;
NeuralOptions neural;
bool port_vulkan_window;

#define CARD(i) ((VkPhysicalDevice)(uintptr_t)(i))
#define CHECK(expr)                                                                                \
    do {                                                                                           \
        if (!(expr)) {                                                                             \
            fprintf(stderr, "test line %d: %s\n", __LINE__, #expr);                                \
            return 1;                                                                              \
        }                                                                                          \
    } while (0)

static unsigned unstable, retry, lists, queries;
static bool reversed, missing, no_depth, no_color, no_id, no_queue, no_timeline, no_api;
static const char* request[] = {"", "VK_TEST_discrete", "VK_TEST_integrated"};

static VKAPI_ATTR VkResult VKAPI_CALL devices(VkInstance instance, uint32_t* count,
                                              VkPhysicalDevice* out) {
    (void)instance;
    *count = 2;
    if (out && unstable) {
        --unstable;
        return VK_INCOMPLETE;
    }
    if (out) {
        out[reversed] = CARD(1);
        out[!reversed] = CARD(2);
    }
    return VK_SUCCESS;
}

static VKAPI_ATTR void VKAPI_CALL properties(VkPhysicalDevice gpu, VkPhysicalDeviceProperties* p) {
    *p = (VkPhysicalDeviceProperties){.vendorID = 0x10de,
                                      .apiVersion = VK_API_VERSION_1_1,
                                      .deviceType = gpu == CARD(1)
                                                        ? VK_PHYSICAL_DEVICE_TYPE_DISCRETE_GPU
                                                        : VK_PHYSICAL_DEVICE_TYPE_INTEGRATED_GPU,
                                      .limits = {.maxBoundDescriptorSets = 4,
                                                 .maxPerStageDescriptorStorageImages = 16,
                                                 .maxDescriptorSetStorageImages = 16,
                                                 .maxPerStageDescriptorStorageBuffers = 256,
                                                 .maxDescriptorSetStorageBuffers = 256,
                                                 .maxPerStageResources = 512}};
    strcpy(p->deviceName, request[(uintptr_t)gpu]);
}

static VKAPI_ATTR void VKAPI_CALL formats(VkPhysicalDevice gpu, VkFormat format,
                                          VkFormatProperties* p) {
    bool fail = gpu == CARD(1) && ((no_depth && format == VK_FORMAT_R32_SFLOAT) ||
                                   (no_color && format == VK_FORMAT_R8G8B8A8_UNORM));
    p->optimalTilingFeatures = fail ? 0 : UINT32_MAX;
}

static VKAPI_ATTR void VKAPI_CALL queues(VkPhysicalDevice gpu, uint32_t* count,
                                         VkQueueFamilyProperties* out) {
    *count = 1;
    if (out) {
        out->queueCount = !(gpu == CARD(1) && no_queue);
        out->queueFlags = VK_QUEUE_COMPUTE_BIT | VK_QUEUE_GRAPHICS_BIT;
    }
}

bool display_family(VkPhysicalDevice gpu, unsigned family) {
    return gpu && !family;
}

static VKAPI_ATTR void VKAPI_CALL basic(VkPhysicalDevice gpu, VkPhysicalDeviceFeatures* p) {
    p->shaderStorageImageExtendedFormats = gpu != VK_NULL_HANDLE;
}

static VKAPI_ATTR void VKAPI_CALL features(VkPhysicalDevice gpu, VkPhysicalDeviceFeatures2* p) {
    VkPhysicalDevicePresentIdFeaturesKHR* ids = p->pNext;
    VkPhysicalDeviceTimelineSemaphoreFeatures* time = ids->pNext;
    ids->presentId = gpu != CARD(1) || !no_id;
    time->timelineSemaphore = gpu != CARD(1) || !no_timeline;
}

bool live_query(VkPhysicalDevice gpu, LiveExtensions* out) {
    ++queries;
    out->count = 1;
    strcpy(out->names[0], request[(uintptr_t)gpu]);
    return !no_api;
}

/** Different devices require different names. Never reuse the last device's query by mistake. */
static VKAPI_ATTR VkResult VKAPI_CALL extensions(VkPhysicalDevice gpu, const char* layer,
                                                 uint32_t* count, VkExtensionProperties* out) {
    if (layer)
        return VK_ERROR_LAYER_NOT_PRESENT;
    ++lists;
    const char* names[] = {VK_KHR_SWAPCHAIN_EXTENSION_NAME, VK_NV_LOW_LATENCY_2_EXTENSION_NAME,
                           VK_KHR_PRESENT_ID_EXTENSION_NAME,
                           VK_KHR_TIMELINE_SEMAPHORE_EXTENSION_NAME, request[(uintptr_t)gpu]};
    *count = gpu == CARD(1) && missing ? 4 : 5;
    if (out && retry) {
        --retry;
        return VK_INCOMPLETE;
    }
    if (out)
        for (unsigned i = 0; i < *count; ++i) {
            out[i].specVersion = (unsigned)(uintptr_t)gpu;
            strcpy(out[i].extensionName, names[i]);
        }
    return VK_SUCCESS;
}

static bool choose(unsigned card, unsigned revision) {
    if (!compute_choose() || vk.gpu != CARD(card) || display.revision != revision)
        return false;
    return !neural.active
               ? !live.extensions.count
               : live.extensions.count == 1 && !strcmp(live.extensions.names[0], request[card]);
}

int main(void) {
    vk = (Compute){.EnumeratePhysicalDevices = devices,
                   .GetPhysicalDeviceProperties = properties,
                   .GetPhysicalDeviceFormatProperties = formats,
                   .GetPhysicalDeviceFeatures = basic,
                   .GetPhysicalDeviceQueueFamilyProperties = queues,
                   .EnumerateDeviceExtensionProperties = extensions};
    display.GetPhysicalDeviceFeatures2 = features;
    unstable = 2;
    CHECK(choose(1,0) && !lists && !queries);
    display.surface = (VkSurfaceKHR)(uintptr_t)3;
    port_vulkan_window = true;
    neural.active = neural.rr = true;
    missing = true;
    CHECK(choose(2,2));
    reversed = true;
    CHECK(choose(2,2));
    reversed = missing = false;
    retry = 2;
    CHECK(choose(1,1) && !retry);
    retry = 3;
    CHECK(choose(2,2));
    no_depth = true;
    CHECK(choose(2,2));
    no_depth = false;
    no_color = true;
    CHECK(choose(1,1));
    neural.generation = 2;
    CHECK(choose(2,2));
    no_color = false;
    no_queue = true;
    CHECK(choose(2,2));
    no_queue = false;
    no_timeline = true;
    CHECK(choose(1,0));
    neural.explicit_latency = true;
    neural.latency = 3;
    CHECK(choose(2,2));
    no_timeline = false;
    no_id = true;
    CHECK(choose(2,2));
    no_api = true;
    CHECK(!compute_choose() && !vk.gpu && !live.extensions.count && !display.revision);
    no_api = false;
    unstable = 3;
    CHECK(!compute_choose() && !vk.gpu && !unstable);
    neural = (NeuralOptions){.latency = 1};
    CHECK(choose(1,0));
    puts("Two GPU selection, per-device extensions, Reflex and hot-plug OK");
    return 0;
}
