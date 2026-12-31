#include "present.h"
#include "readback.h"

static bool dispatch(Gpu* g, Tile tile, Tile core, bool denoise, uint32_t options, bool first,
                     bool submit) {
    if (first && !commands_begin(g))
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
        gpu_dispatch(g, tile.width, tile.height, false);
    else
        g->d.vkCmdTraceRaysKHR(g->cmd, g->regions, g->regions + 1, g->regions + 2, g->regions + 3,
                               tile.width, tile.height, 1);
    gpu_time_mark(g, TIME_TRACE);
    VkMemoryBarrier barrier = {.sType = VK_STRUCTURE_TYPE_MEMORY_BARRIER,
                               .srcAccessMask = VK_ACCESS_SHADER_WRITE_BIT,
                               .dstAccessMask =
                                   VK_ACCESS_SHADER_READ_BIT | VK_ACCESS_SHADER_WRITE_BIT};
    if (denoise) {
        vkCmdPipelineBarrier(g->cmd, producer, VK_PIPELINE_STAGE_COMPUTE_SHADER_BIT, 0, 1, &barrier,
                             0, NULL, 0, NULL);
        vkCmdBindPipeline(g->cmd, VK_PIPELINE_BIND_POINT_COMPUTE, g->filter);
        vkCmdBindDescriptorSets(g->cmd, VK_PIPELINE_BIND_POINT_COMPUTE, g->pipeline_layout, 0, 1,
                                &g->set, 0, NULL);
        gpu_dispatch(g, tile.width, tile.height, true);
        gpu_time_mark(g, TIME_FILTER);
    }
    if (options & FILM_GUIDES) {
        barrier.dstAccessMask = VK_ACCESS_TRANSFER_READ_BIT;
        vkCmdPipelineBarrier(g->cmd, producer | VK_PIPELINE_STAGE_COMPUTE_SHADER_BIT,
                             VK_PIPELINE_STAGE_TRANSFER_BIT, 0, 1, &barrier, 0, NULL, 0, NULL);
        surface_guides(g, tile, core, options);
        gpu_time_mark(g, TIME_GUIDES);
    }
    if (options & FILM_DEVICE) {
        /** Both scratch buffers are reused by the next tile. Include the copy and all filter
         * reads before allowing new writes, including across command buffer boundaries. */
        barrier.srcAccessMask |= VK_ACCESS_TRANSFER_READ_BIT | VK_ACCESS_SHADER_READ_BIT;
        barrier.dstAccessMask = VK_ACCESS_SHADER_READ_BIT | VK_ACCESS_SHADER_WRITE_BIT;
        vkCmdPipelineBarrier(
            g->cmd,
            producer | VK_PIPELINE_STAGE_COMPUTE_SHADER_BIT | VK_PIPELINE_STAGE_TRANSFER_BIT,
            producer | VK_PIPELINE_STAGE_COMPUTE_SHADER_BIT, 0, 1, &barrier, 0, NULL, 0, NULL);
        if (submit && g->scene.size > sizeof(Scene)) {
            barrier.srcAccessMask = VK_ACCESS_SHADER_WRITE_BIT;
            barrier.dstAccessMask = VK_ACCESS_HOST_READ_BIT;
            vkCmdPipelineBarrier(g->cmd, producer, VK_PIPELINE_STAGE_HOST_BIT, 0, 1, &barrier, 0,
                                 NULL, 0, NULL);
        }
        return !submit || commands_submit(g);
    }
    barrier.dstAccessMask = VK_ACCESS_HOST_READ_BIT;
    vkCmdPipelineBarrier(g->cmd, producer | VK_PIPELINE_STAGE_COMPUTE_SHADER_BIT,
                         VK_PIPELINE_STAGE_HOST_BIT, 0, 1, &barrier, 0, NULL, 0, NULL);
    return commands_submit(g) && buffer_sync(&g->d, &g->pixels, true) &&
           (!g->filtered.mapped || buffer_sync(&g->d, &g->filtered, true));
}

static uint32_t min_u32(uint32_t a, uint32_t b) {
    return a < b ? a : b;
}

bool gpu_render(Gpu* g, Frame* frame, int denoise) {
    present_render(g);
    uint32_t w = frame->scene.width, h = frame->scene.height;
    /** Bound readback memory independently of output resolution. Supply the
     * filter two neighboring pixels on all interior edges to avoid visible seams. */
    const uint32_t tile_size = 512, border = denoise ? 2 : 0;
    uint32_t max_pixels = min_u32(w, tile_size + 2 * border) * min_u32(h, tile_size + 2 * border);
    if ((!g->d.compute && max_pixels > g->d.rt.maxRayDispatchInvocationCount) ||
        (size_t)max_pixels * sizeof(Pixel) > g->d.properties.limits.maxStorageBufferRange)
        return false;
    g->vertices.written = g->texels.written = g->texel_copied = 0;
    /** A material slot lives in position.w. Its changes do not move triangles or alter the BVH. */
    if (!frame->dirty && frame->bindings.count && !buffer_bindings(g, frame))
        return false;
    if (!frame->dirty && !g->d.compute)
        acceleration_reused(g, frame);
    if (frame->dirty) {
        /** Command submissions finish before the next scene upload. Return
         * surplus pages promptly, including the tail of a mixed mesh buffer. */
        size_t needed = (size_t)frame->triangles * 3 * sizeof(Vertex);
        if (frame->pressure.reclaimable && g->vertices.size > needed + 4095)
            buffer_free(&g->d, &g->vertices);
        if (!(g->d.compute ? upload_compute(g, frame) : acceleration_build(g, frame)))
            return false;
    }
    if (frame->dirty || frame->texels_dirty) {
        size_t bytes = (size_t)frame->texel_count * sizeof(uint32_t);
        if (bytes > g->d.properties.limits.maxStorageBufferRange || !buffer_texels(g, frame))
            return false;
    }
    const size_t aux = auxiliaries(frame, denoise, max_pixels);
    if (!aux)
        return false;
    const bool guides = frame->scene.options & FILM_GUIDES;
    const bool film = frame->pixels != NULL;
    const bool host = film && (denoise || !guides || (frame->scene.options & FILM_VARIANCE));
    const size_t records = film || denoise ? max_pixels : 1;
    if (g->pixels.buffer && film != (g->pixels.mapped != NULL))
        buffer_free(&g->d, &g->pixels);
    if (g->filtered.buffer && host != (g->filtered.mapped != NULL))
        buffer_free(&g->d, &g->filtered);
    /** Append the feedback bitmap to the scene binding to preserve the six-buffer device
     * requirement. Ordinary scenes upload no extra bytes and need no readback. */
    size_t bitmap = frame->feedback ? frame->feedback->words * sizeof(uint32_t) : 0;
    if (!buffer_create(&g->d, &g->scene, sizeof(Scene) + bitmap, VK_BUFFER_USAGE_STORAGE_BUFFER_BIT,
                       true))
        return false;
    memcpy(g->scene.mapped, &frame->scene, sizeof(Scene));
    uint32_t* marks = (uint32_t*)((uint8_t*)g->scene.mapped + sizeof(Scene));
    if (bitmap)
        memset(marks, 0, bitmap);
    if (!buffer_sync(&g->d, &g->scene, false) ||
        !buffer_create(&g->d, &g->pixels, records * sizeof(Pixel),
                       VK_BUFFER_USAGE_STORAGE_BUFFER_BIT, film) ||
        !buffer_create(&g->d, &g->filtered, aux,
                       VK_BUFFER_USAGE_STORAGE_BUFFER_BIT | VK_BUFFER_USAGE_TRANSFER_SRC_BIT, host))
        return false;
    gpu_pressure(g, frame);
    descriptors_update(g);

    /** Bound work per submission for high sample counts while batching real-time tiles. */
    const Scene* s = &frame->scene;
    unsigned cost = s->samples * s->aa * s->aa * (1 + s->bounces);
    unsigned limit = film || !cost ? 1 : min_u32(TILE_BATCH, 1 + 47 / cost);
    unsigned pending = 0;
    for (uint32_t y = 0; y < h; y += tile_size) {
        for (uint32_t x = 0; x < w; x += tile_size) {
            uint32_t left = x ? x - border : 0, top = y ? y - border : 0;
            Tile tile = {left, top, min_u32(w, x + tile_size + border) - left,
                         min_u32(h, y + tile_size + border) - top};
            Tile core = {x, y, min_u32(w - x, tile_size), min_u32(h - y, tile_size)};
            bool submit = pending + 1 == limit || (x + core.width == w && y + core.height == h);
            if (!dispatch(g, tile, core, denoise, s->options, !pending, submit))
                return false;
            pending = submit ? 0 : pending + 1;
            if (!film)
                continue;
            for (uint32_t j = y; j < y + core.height; ++j) {
                size_t offset = (j - top) * tile.width + x - left;
                readback(g, frame, denoise, tile.width * tile.height, offset, j * w + x,
                         core.width);
            }
        }
    }
    if (bitmap) {
        if (!buffer_sync(&g->d, &g->scene, true))
            return false;
        page_feedback_merge(frame->feedback, marks);
    }
    if (g->profile.pool) {
        unsigned tiles = ((w + tile_size - 1) / tile_size) * ((h + tile_size - 1) / tile_size);
        g->profile.batches += (tiles + limit - 1) / limit;
        size_t stride = sizeof(Pixel) + (denoise ? sizeof(Vec4) : 0) +
                        ((s->options & FILM_VARIANCE) ? sizeof(float) : 0);
        if (film)
            g->profile.film_bytes += frame->pixel_count * stride;
    }
    if (guides) {
        frame->guides_changed = false;
        frame->hdr_changed = frame->filter_matches = (denoise == 2);
        g->guides->hdr_overridden = false;
        g->guides->ready = true;
    }
    return true;
}
