#define _POSIX_C_SOURCE 200809L
#include "pipeline_cache.h"
#undef NDEBUG
#include <assert.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

/** A driver returning a real version-one header and a deterministic opaque payload.
 * The production adapter tests separately exercise real Vulkan pipeline creation. */
static VkPhysicalDeviceProperties gpu;
static unsigned char data[97];
static unsigned opens, loaded, closes;
static size_t offered = sizeof(data);
static bool retry, unavailable;

static VKAPI_ATTR VkResult VKAPI_CALL create(VkDevice device, const VkPipelineCacheCreateInfo* info,
                                            const VkAllocationCallbacks* allocator,
                                            VkPipelineCache* cache) {
    assert(!device && !allocator && info->sType == VK_STRUCTURE_TYPE_PIPELINE_CACHE_CREATE_INFO);
    ++opens;
    if (info->initialDataSize) {
        assert(info->initialDataSize == sizeof(data));
        assert(!memcmp(info->pInitialData, data, sizeof(data)));
        ++loaded;
        if (retry)
            return VK_ERROR_INITIALIZATION_FAILED;
    }
    if (unavailable)
        return VK_ERROR_OUT_OF_HOST_MEMORY;
    *cache = (VkPipelineCache)(uintptr_t)1;
    return VK_SUCCESS;
}

static VKAPI_ATTR void VKAPI_CALL destroy(VkDevice device, VkPipelineCache cache,
                                         const VkAllocationCallbacks* allocator) {
    assert(!device && !allocator && cache);
    ++closes;
}

static VKAPI_ATTR VkResult VKAPI_CALL readback(VkDevice d, VkPipelineCache cache, size_t* n,
                                               void* out) {
    assert(!d && cache);
    if (out) {
        assert(*n == sizeof(data));
        memcpy(out, data, sizeof(data));
    }
    *n = offered;
    return VK_SUCCESS;
}

static void open_cache(PipelineCache* c, uint64_t build) {
    PipelineApi api = {create, destroy, readback};
    pipeline_cache_open(c, api, VK_NULL_HANDLE, &gpu, "probe", true, build);
    const VkPipelineCreationFeedbackCreateInfoEXT* info = pipeline_observe(c, 0);
    assert(info && !pipeline_observe(c, PIPELINE_SLOTS));
    info->pPipelineCreationFeedback->flags = VK_PIPELINE_CREATION_FEEDBACK_VALID_BIT_EXT;
    if (c->metrics.loaded)
        info->pPipelineCreationFeedback->flags |=
            VK_PIPELINE_CREATION_FEEDBACK_APPLICATION_PIPELINE_CACHE_HIT_BIT_EXT;
    info->pPipelineCreationFeedback->duration = 857;
    pipeline_record(c, 0, 2);
    assert(c->metrics.valid == 1 && c->metrics.count == 2 && c->metrics.ns == 857);
    assert(c->metrics.hits == (c->metrics.loaded != 0));
}

static void invalidate(const char* name, long offset) {
    FILE* f = fopen(name, "r+b");
    assert(f && !fseek(f, offset, SEEK_SET));
    int prior = fgetc(f);
    assert(prior != EOF && !fseek(f, offset, SEEK_SET));
    assert(fputc(prior ^ 1, f) != EOF && !fclose(f));
}

int main(void) {
    char root[] = "/tmp/tenon-vk-cache-XXXXXX";
    assert(mkdtemp(root) && !setenv("TENON_VK_CACHE_DIR", root, 1));
    unsetenv("TENON_NO_CACHE");
    unsetenv("TENON_CACHE_READ_ONLY");
    gpu.vendorID = 275;
    gpu.deviceID = 431;
    gpu.driverVersion = 105;
    gpu.pipelineCacheUUID[3] = 88;
    uint32_t header[] = {32, VK_PIPELINE_CACHE_HEADER_VERSION_ONE, gpu.vendorID, gpu.deviceID};
    memcpy(data, header, 16);
    memcpy(data + 16, gpu.pipelineCacheUUID, 16);
    data[83] = 63;
    PipelineCache c;
    open_cache(&c, 7);
    pipeline_cache_close(&c);
    assert(!loaded && c.metrics.written == sizeof(data));
    char file[4096];
    strcpy(file, c.file.path);
    open_cache(&c, 7);
    pipeline_cache_close(&c);
    assert(loaded == 1 && !c.metrics.written);
    retry = true;
    open_cache(&c, 7);
    assert(opens == 4 && loaded == 2 && !c.metrics.loaded && c.handle);
    pipeline_cache_close(&c);
    retry = false;
    assert(!setenv("TENON_CACHE_READ_ONLY", "1", 1));
    open_cache(&c, 8);
    pipeline_cache_close(&c);
    assert(!c.metrics.loaded && !c.metrics.written);
    ++gpu.driverVersion;
    open_cache(&c, 7);
    pipeline_cache_close(&c);
    assert(!c.metrics.loaded);
    --gpu.driverVersion;
    open_cache(&c, 7);
    pipeline_cache_close(&c);
    assert(c.metrics.loaded && !c.metrics.written);
    unsetenv("TENON_CACHE_READ_ONLY");

    /** Corrupt the signature, ABI, driver identifier, payload size and opaque payload. */
    long offsets[] = {0, 12, 8, 28, 83, 136};
    for (size_t i = 0; i < sizeof(offsets) / sizeof(offsets[0]); ++i) {
        invalidate(file, offsets[i]);
        open_cache(&c, 7);
        pipeline_cache_close(&c);
        assert(!c.metrics.loaded && c.metrics.written == sizeof(data));
    }
    assert(!truncate(file, 41));
    open_cache(&c, 7);
    pipeline_cache_close(&c);
    assert(!c.metrics.loaded && c.metrics.written == sizeof(data));
    assert(!unlink(file));
    offered = 32;
    open_cache(&c, 7);
    pipeline_cache_close(&c);
    assert(!c.metrics.written && !c.metrics.loaded);
    offered = PIPELINE_MAX_BYTES + 1;
    open_cache(&c, 7);
    pipeline_cache_close(&c);
    assert(!c.metrics.written);
    offered = sizeof(data);
    data[16] ^= 1;
    open_cache(&c, 7);
    pipeline_cache_close(&c);
    assert(!c.metrics.written);
    data[16] ^= 1;
    assert(!setenv("TENON_NO_CACHE", "1", 1));
    open_cache(&c, 7);
    pipeline_cache_close(&c);
    assert(!c.metrics.written && !c.file.path[0]);
    unavailable = true;
    open_cache(&c, 7);
    assert(!c.handle);
    pipeline_cache_close(&c);
    assert(opens == closes + 2);
    assert(!rmdir(root));
    return 0;
}
