#ifndef TENON_PIPELINE_CACHE_H
#define TENON_PIPELINE_CACHE_H
#include "pipeline_file.h"
#include <vulkan/vulkan_core.h>

enum { PIPELINE_SLOTS = 8, PIPELINE_MAX_BYTES = 64 * 1024 * 1024 };
typedef struct {
    PFN_vkCreatePipelineCache create;
    PFN_vkDestroyPipelineCache destroy;
    PFN_vkGetPipelineCacheData data;
} PipelineApi;

typedef struct {
    uint32_t count, valid, hits, loaded, written;
    uint64_t ns, offered;
} PipelineMetrics;

typedef struct {
    PipelineApi api;
    PipelineFile file;
    PipelineMetrics metrics;
    VkPipelineCache handle;
    VkDevice device;
    VkPipelineCreationFeedbackEXT values[PIPELINE_SLOTS];
    VkPipelineCreationFeedbackCreateInfoEXT info[PIPELINE_SLOTS];
    uint64_t digest, shaders;
    uint32_t vendor, product, driver;
    uint8_t uuid[VK_UUID_SIZE];
    const char* role;
    bool feedback, reported;
} PipelineCache;

/** Cache data belongs to this adapter, driver, architecture and complete shader family.
 * A read, extension or driver-cache failure leaves the regular pipeline path usable. */
bool pipeline_feedback_available(VkPhysicalDevice gpu, PFN_vkEnumerateDeviceExtensionProperties fn);
void pipeline_cache_open(PipelineCache* cache, PipelineApi api, VkDevice device,
                         const VkPhysicalDeviceProperties* properties, const char* role,
                         bool feedback, uint64_t shaders);
uint64_t pipeline_digest(uint64_t hash, const void* bytes, size_t size);
const void* pipeline_observe(PipelineCache* cache, uint32_t slot);
void pipeline_record(PipelineCache* cache, uint32_t start, uint32_t count);
void pipeline_trace(PipelineCache* cache, FILE* out);
void pipeline_cache_close(PipelineCache* cache);
#endif
