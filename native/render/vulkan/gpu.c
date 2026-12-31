#include "present.h"
#include "geometry.h"
#include "../preview.h"
#include "../../assets/page_vulkan.h"
#include <stdlib.h>
#include <string.h>

Gpu* gpu_create(int index, bool require_gpu, bool compute, unsigned dlss, int* status) {
    *status = -1;
    Gpu* g = calloc(1, sizeof(*g));
    if (!g)
        return NULL;
    int result = rt_device_open(&g->d, index, require_gpu, compute, dlss);
    if (result != 1) {
        *status = result;
        free(g);
        return NULL;
    }
    VkPhysicalDeviceProperties* p = &g->d.properties;
    fprintf(stderr, "Tenon Vulkan %s: %s (%s, Vulkan %u.%u.%u)\n", compute ? "Compute" : "RT",
            p->deviceName, p->deviceType == VK_PHYSICAL_DEVICE_TYPE_CPU ? "software" : "device",
            VK_API_VERSION_MAJOR(p->apiVersion), VK_API_VERSION_MINOR(p->apiVersion),
            VK_API_VERSION_PATCH(p->apiVersion));
    VkCommandPoolCreateInfo pool = {.sType = VK_STRUCTURE_TYPE_COMMAND_POOL_CREATE_INFO,
                                    .queueFamilyIndex = g->d.family};
    if (!VK_OK(vkCreateCommandPool(g->d.device, &pool, NULL, &g->pool)))
        goto fail;
    VkCommandBufferAllocateInfo alloc = {.sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_ALLOCATE_INFO,
                                         .commandPool = g->pool,
                                         .level = VK_COMMAND_BUFFER_LEVEL_PRIMARY,
                                         .commandBufferCount = 1};
    if (!VK_OK(vkAllocateCommandBuffers(g->d.device, &alloc, &g->cmd)) || !pipeline_create(g) ||
        !buffer_create(&g->d, &g->scene, sizeof(Scene), VK_BUFFER_USAGE_STORAGE_BUFFER_BIT, true))
        goto fail;
#ifdef TENON_NGX
    if (dlss && !ngx_open(g)) {
        *status = 0;
        goto fail;
    }
#endif
    if (!present_attach(g)) {
        *status = 0;
        goto fail;
    }
    g->heap_feedback = tv_has_budget(g->d.gpu, vkEnumerateDeviceExtensionProperties);
    *status = 1;
    return g;
fail:
    gpu_destroy(g);
    return NULL;
}

void gpu_pressure(Gpu* g, Frame* f) {
    TvPressure* p = &f->pressure;
    bool ready = g->vertices.buffer != VK_NULL_HANDLE;
    if (g->heap_feedback && (p->samples <= 1 || p->samples % 30 == 0))
        tv_query(p, g->d.gpu, ready ? g->vertices.heap : UINT32_MAX,
                 vkGetPhysicalDeviceMemoryProperties2);
    uint64_t total = g->scene.size + g->texels.size + g->pixels.size + g->filtered.size +
                     g->nodes.size + g->vertices.size + g->instance.size + g->sbt.size +
                     geometry_bytes(g) + g->tlas.storage.size + g->d.surface_bytes;
    tv_measure(p, g->d.properties.limits.maxStorageBufferRange, total, g->vertices.size,
               (uint64_t)f->paged_faces * 3 * sizeof(Vertex));
}

int64_t gpu_property(const Gpu* g, int field) {
    const VkPhysicalDeviceProperties* p = &g->d.properties;
    const uint32_t values[] = {0, p->vendorID, p->deviceType, p->deviceID, p->apiVersion};
    if (field == 5 || field == 6)
        return (int64_t)(field == 5 ? g->vertices.written : g->vertices.size);
    if (field >= 7)
        return (int64_t)(field == 7   ? g->texels.written
                         : field == 8 ? g->texel_copied
                                      : g->texels.size);
    return values[field];
}

/** Keep the expensive driver pipelines and immutable shader binding table. Discard all
 * frame-specific resources and the entire acceleration structure between drafts. */
bool gpu_suspend(Gpu* g) {
    if (g->d.windowed || g->d.surface || g->d.dlss || g->ngx || g->guides ||
        vkDeviceWaitIdle(g->d.device) != VK_SUCCESS ||
        vkResetCommandPool(g->d.device, g->pool, VK_COMMAND_POOL_RESET_RELEASE_RESOURCES_BIT) != VK_SUCCESS)
        return false;
    gpu_time_free(g);
    acceleration_free(g);
    buffer_free(&g->d, &g->nodes);
    buffer_free(&g->d, &g->texels);
    buffer_free(&g->d, &g->pixels);
    buffer_free(&g->d, &g->filtered);
    g->texel_revision = g->texel_copied = 0;
    return true;
}

void gpu_destroy(Gpu* g) {
    if (!g)
        return;
    vkDeviceWaitIdle(g->d.device);
    gpu_time_free(g);
    present_detach(g);
#ifdef TENON_NGX
    ngx_close(g);
#endif
    vkDestroyCommandPool(g->d.device, g->pool, NULL);
    pipeline_destroy(g);
    acceleration_free(g);
    buffer_free(&g->d, &g->nodes);
    buffer_free(&g->d, &g->scene);
    buffer_free(&g->d, &g->texels);
    buffer_free(&g->d, &g->pixels);
    buffer_free(&g->d, &g->filtered);
    rt_device_close(&g->d);
    free(g);
}
