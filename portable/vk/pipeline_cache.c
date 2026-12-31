#if !defined(TENON_PORTABLE) || defined(TENON_COMPUTE)
#include "pipeline_cache.h"
#include <inttypes.h>
#include <stdlib.h>
#include <string.h>

typedef struct {
    char signature[8];
    uint32_t driver, abi;
    uint64_t shaders, size, checksum;
} Envelope;

bool pipeline_feedback_available(VkPhysicalDevice gpu, PFN_vkEnumerateDeviceExtensionProperties fn) {
    uint32_t n = 0;
    if (fn(gpu, NULL, &n, NULL) != VK_SUCCESS || !n)
        return false;
    VkExtensionProperties* names = calloc(n, sizeof(*names));
    if (!names)
        return false;
    bool found = false;
    if (fn(gpu, NULL, &n, names) == VK_SUCCESS)
        for (uint32_t i = 0; i < n; ++i)
            if (!strcmp(names[i].extensionName, VK_EXT_PIPELINE_CREATION_FEEDBACK_EXTENSION_NAME))
                found = true;
    free(names);
    return found;
}

/** Fingerprint shader inputs and detect truncated or accidentally damaged local files. */
uint64_t pipeline_digest(uint64_t hash, const void* bytes, size_t size) {
    const uint8_t* data = bytes;
    if (!hash)
        hash = UINT64_C(14695981039346656037);
    for (size_t i = 0; i < size; ++i)
        hash = (hash ^ data[i]) * UINT64_C(1099511628211);
    return hash;
}

/** Version one has a fixed 32-byte little-endian header. A header alone saves no work. */
static bool compatible(const PipelineCache* c, const void* blob, size_t size) {
    const uint32_t prefix[] = {32, VK_PIPELINE_CACHE_HEADER_VERSION_ONE, c->vendor, c->product};
    return size > 32 && size <= PIPELINE_MAX_BYTES && !memcmp(blob, prefix, sizeof(prefix)) &&
           !memcmp((const uint8_t*)blob + 16, c->uuid, VK_UUID_SIZE);
}

static void* load(PipelineCache* c, size_t* count) {
    FILE* f = pipeline_reader(&c->file);
    if (!f)
        return NULL;
    Envelope h;
    void* bytes = NULL;
    if (fread(&h, 1, sizeof(h), f) == sizeof(h) && !memcmp(h.signature, "TNVK-01", 8) &&
        h.driver == c->driver && h.abi == sizeof(void*) && h.shaders == c->shaders &&
        h.size > 32 && h.size <= PIPELINE_MAX_BYTES)
        bytes = malloc((size_t)h.size);
    if (bytes) {
        size_t n = (size_t)h.size;
        if (fread(bytes, 1, n, f) == n && fgetc(f) == EOF && !ferror(f) &&
            compatible(c, bytes, n) && h.checksum == pipeline_digest(0, bytes, n)) {
            *count = n;
            c->digest = h.checksum;
        } else {
            free(bytes);
            bytes = NULL;
        }
    }
    fclose(f);
    return bytes;
}

void pipeline_cache_open(PipelineCache* c, PipelineApi api, VkDevice device,
                         const VkPhysicalDeviceProperties* p, const char* role, bool feedback,
                         uint64_t shaders) {
    *c = (PipelineCache){.api = api, .device = device, .vendor = p->vendorID, .product = p->deviceID,
                         .driver = p->driverVersion, .shaders = shaders, .role = role,
                         .feedback = feedback};
    memcpy(c->uuid, p->pipelineCacheUUID, VK_UUID_SIZE);
    char key[96];
    snprintf(key, sizeof(key), "%s-%08x-%08x-%016" PRIx64, role, c->vendor, c->product,
             pipeline_digest(0, c->uuid, VK_UUID_SIZE));
    VkPipelineCacheCreateInfo info = {.sType = VK_STRUCTURE_TYPE_PIPELINE_CACHE_CREATE_INFO};
    void* initial = NULL;
    if (pipeline_location(&c->file, key))
        initial = load(c, &info.initialDataSize);
    info.pInitialData = initial;
    VkResult result = api.create(device, &info, NULL, &c->handle);
    free(initial);
    if (result != VK_SUCCESS && info.initialDataSize) {
        info.initialDataSize = 0;
        info.pInitialData = NULL;
        c->digest = 0;
        result = api.create(device, &info, NULL, &c->handle);
    }
    if (result == VK_SUCCESS)
        c->metrics.loaded = (uint32_t)info.initialDataSize;
    else
        c->handle = VK_NULL_HANDLE;
}

const void* pipeline_observe(PipelineCache* c, uint32_t slot) {
    if (!c->feedback || slot >= PIPELINE_SLOTS)
        return NULL;
    c->values[slot] = (VkPipelineCreationFeedbackEXT){0};
    c->info[slot] = (VkPipelineCreationFeedbackCreateInfoEXT){
        .sType = VK_STRUCTURE_TYPE_PIPELINE_CREATION_FEEDBACK_CREATE_INFO_EXT,
        .pPipelineCreationFeedback = c->values + slot};
    return c->info + slot;
}

void pipeline_record(PipelineCache* c, uint32_t start, uint32_t count) {
    if (start >= PIPELINE_SLOTS || count > PIPELINE_SLOTS - start)
        return;
    c->metrics.count += count;
    for (unsigned i = start; i < start + count; ++i) {
        VkPipelineCreationFeedbackEXT v = c->values[i];
        if (!(v.flags & VK_PIPELINE_CREATION_FEEDBACK_VALID_BIT_EXT))
            continue;
        c->metrics.valid++;
        c->metrics.ns += v.duration;
        if (v.flags & VK_PIPELINE_CREATION_FEEDBACK_APPLICATION_PIPELINE_CACHE_HIT_BIT_EXT)
            c->metrics.hits++;
    }
}

static void save(PipelineCache* c) {
    size_t n = 0;
    if (!c->file.writable || !c->metrics.count ||
        c->api.data(c->device, c->handle, &n, NULL) != VK_SUCCESS)
        return;
    c->metrics.offered = n;
    if (n <= 32 || n > PIPELINE_MAX_BYTES)
        return;
    void* bytes = malloc(n);
    if (!bytes)
        return;
    size_t capacity = n;
    if (c->api.data(c->device, c->handle, &n, bytes) == VK_SUCCESS && n <= capacity &&
        compatible(c, bytes, n)) {
        uint64_t hash = pipeline_digest(0, bytes, n);
        Envelope h = {"TNVK-01", c->driver, sizeof(void*), c->shaders, n, hash};
        if (hash != c->digest && pipeline_publish(&c->file, &h, sizeof(h), bytes, n))
            c->metrics.written = (uint32_t)n;
    }
    free(bytes);
}

/** Keep creation cost separate from per-frame GPU timestamps. Missing feedback is
 * not a measured miss. A driver may report the compute pass but omit the RT pipeline. */
void pipeline_trace(PipelineCache* c, FILE* out) {
    PipelineMetrics m = c->metrics;
    if (!m.count || c->reported)
        return;
    fprintf(out, ",\"pipelines\":{\"created\":%u,\"valid\":%u,\"loaded\":%u", m.count, m.valid,
            m.loaded);
    if (m.valid)
        fprintf(out, ",\"hits\":%u,\"ns\":%" PRIu64, m.hits, m.ns);
    fputc('}', out);
    c->reported = true;
}

void pipeline_cache_close(PipelineCache* c) {
    if (c->handle) {
        save(c);
        c->api.destroy(c->device, c->handle, NULL);
        c->handle = VK_NULL_HANDLE;
    }
    if (c->role && getenv("TENON_VK_CACHE_REPORT")) {
        PipelineMetrics m = c->metrics;
        fprintf(stderr,
                "Tenon | Vulkan pipelines %s | created %u | valid %u | hits %u | ns %" PRIu64
                " | loaded %u | written %u | offered %" PRIu64 "\n",
                c->role, m.count, m.valid, m.hits, m.ns, m.loaded, m.written, m.offered);
    }
}
#endif
