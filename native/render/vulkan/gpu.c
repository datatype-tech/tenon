#include "gpu.h"
#include "../../assets/page_vulkan.h"
#include <stdlib.h>
#include <string.h>

Gpu* gpu_create(int index, bool require_gpu, bool compute, bool dlss, int* status) {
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
                     g->blas.storage.size + g->tlas.storage.size;
    tv_measure(p, g->d.properties.limits.maxStorageBufferRange, total, g->vertices.size,
               (uint64_t)f->paged_faces * 3 * sizeof(Vertex));
}

int64_t gpu_property(const Gpu* g, int field) {
    const VkPhysicalDeviceProperties* p = &g->d.properties;
    const uint32_t values[] = {0, p->vendorID, p->deviceType, p->deviceID, p->apiVersion};
    if (field == 5 || field == 6)
        return (int64_t)(field == 5 ? g->vertices.written : g->vertices.size);
    return values[field];
}

void gpu_destroy(Gpu* g) {
    if (!g)
        return;
    vkDeviceWaitIdle(g->d.device);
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

typedef struct {
    uint32_t x, y, width, height;
} Tile;

static bool dispatch(Gpu* g, Tile tile, bool denoise) {
    if (!commands_begin(g))
        return false;
    const VkPipelineBindPoint point =
        g->d.compute ? VK_PIPELINE_BIND_POINT_COMPUTE : VK_PIPELINE_BIND_POINT_RAY_TRACING_KHR;
    VkPipelineStageFlags producer = g->d.compute ? VK_PIPELINE_STAGE_COMPUTE_SHADER_BIT
                                                 : VK_PIPELINE_STAGE_RAY_TRACING_SHADER_BIT_KHR;
    VkShaderStageFlags stages = VK_SHADER_STAGE_COMPUTE_BIT;
    if (!g->d.compute)
        stages |= VK_SHADER_STAGE_RAYGEN_BIT_KHR;
    vkCmdBindPipeline(g->cmd, point, g->pipeline);
    vkCmdBindDescriptorSets(g->cmd, point, g->pipeline_layout, 0, 1, &g->set, 0, NULL);
    vkCmdPushConstants(g->cmd, g->pipeline_layout, stages, 0, sizeof(tile), &tile);
    if (g->d.compute)
        vkCmdDispatch(g->cmd, (tile.width + 7) / 8, (tile.height + 7) / 8, 1);
    else
        g->d.vkCmdTraceRaysKHR(g->cmd, g->regions, g->regions + 1, g->regions + 2, g->regions + 3,
                               tile.width, tile.height, 1);
    VkMemoryBarrier barrier = {.sType = VK_STRUCTURE_TYPE_MEMORY_BARRIER,
                               .srcAccessMask = VK_ACCESS_SHADER_WRITE_BIT,
                               .dstAccessMask = VK_ACCESS_SHADER_READ_BIT};
    if (denoise) {
        vkCmdPipelineBarrier(g->cmd, producer, VK_PIPELINE_STAGE_COMPUTE_SHADER_BIT, 0, 1, &barrier,
                             0, NULL, 0, NULL);
        vkCmdBindPipeline(g->cmd, VK_PIPELINE_BIND_POINT_COMPUTE, g->filter);
        vkCmdBindDescriptorSets(g->cmd, VK_PIPELINE_BIND_POINT_COMPUTE, g->pipeline_layout, 0, 1,
                                &g->set, 0, NULL);
        vkCmdDispatch(g->cmd, (tile.width + 7) / 8, (tile.height + 7) / 8, 1);
    }
    barrier.dstAccessMask = VK_ACCESS_HOST_READ_BIT;
    vkCmdPipelineBarrier(g->cmd, producer | VK_PIPELINE_STAGE_COMPUTE_SHADER_BIT,
                         VK_PIPELINE_STAGE_HOST_BIT, 0, 1, &barrier, 0, NULL, 0, NULL);
    return commands_submit(g) && buffer_sync(&g->d, &g->pixels, true) &&
           (!denoise || buffer_sync(&g->d, &g->filtered, true));
}

static uint32_t min_u32(uint32_t a, uint32_t b) {
    return a < b ? a : b;
}

bool gpu_render(Gpu* g, Frame* frame, bool denoise) {
    uint32_t w = frame->scene.width, h = frame->scene.height;
    // Bound readback memory independently of output resolution. Supply the
    // filter two neighboring pixels on all interior edges to avoid visible seams.
    const uint32_t tile_size = 512, border = denoise ? 2 : 0;
    uint32_t max_pixels = min_u32(w, tile_size + 2 * border) * min_u32(h, tile_size + 2 * border);
    if ((!g->d.compute && max_pixels > g->d.rt.maxRayDispatchInvocationCount) ||
        (size_t)max_pixels * sizeof(Pixel) > g->d.properties.limits.maxStorageBufferRange)
        return false;
    g->vertices.written = 0;
    if (frame->dirty) {
        // Command submissions finish before the next scene upload. Return
        // surplus pages promptly, including the tail of a mixed mesh buffer.
        size_t needed = (size_t)frame->triangles * 3 * sizeof(Vertex);
        if (frame->pressure.reclaimable && g->vertices.size > needed + 4095)
            buffer_free(&g->d, &g->vertices);
        size_t bytes = frame->texel_count * sizeof(uint32_t);
        if (g->texels.size > bytes + 4095)
            buffer_free(&g->d, &g->texels);
        if (bytes > g->d.properties.limits.maxStorageBufferRange ||
            !(g->d.compute ? upload_compute(g, frame) : acceleration_build(g, frame)) ||
            !buffer_create(&g->d, &g->texels, bytes ? bytes : 4, VK_BUFFER_USAGE_STORAGE_BUFFER_BIT,
                           true))
            return false;
        if (bytes) {
            memcpy(g->texels.mapped, frame->texels, bytes);
            if (!buffer_sync(&g->d, &g->texels, false))
                return false;
        }
    }
    memcpy(g->scene.mapped, &frame->scene, sizeof(Scene));
    if (!buffer_sync(&g->d, &g->scene, false) ||
        !buffer_create(&g->d, &g->pixels, max_pixels * sizeof(Pixel),
                       VK_BUFFER_USAGE_STORAGE_BUFFER_BIT, true) ||
        !buffer_create(&g->d, &g->filtered, (denoise ? max_pixels : 1) * sizeof(Vec4),
                       VK_BUFFER_USAGE_STORAGE_BUFFER_BIT, true))
        return false;
    gpu_pressure(g, frame);
    descriptors_update(g);

    for (uint32_t y = 0; y < h; y += tile_size) {
        for (uint32_t x = 0; x < w; x += tile_size) {
            uint32_t left = x ? x - border : 0, top = y ? y - border : 0;
            Tile tile = {left, top, min_u32(w, x + tile_size + border) - left,
                         min_u32(h, y + tile_size + border) - top};
            if (!dispatch(g, tile, denoise))
                return false;
            for (uint32_t j = y; j < min_u32(h, y + tile_size); ++j) {
                size_t offset = (j - top) * tile.width + x - left;
                Pixel* row = frame->pixels + j * w + x;
                uint32_t length = min_u32(w - x, tile_size);
                memcpy(row, (Pixel*)g->pixels.mapped + offset, length * sizeof(Pixel));
                if (denoise)
                    for (uint32_t i = 0; i < length; ++i)
                        row[i].color_depth = ((Vec4*)g->filtered.mapped)[offset + i];
            }
        }
    }
    return true;
}
