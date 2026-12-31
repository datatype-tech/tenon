#ifdef TENON_COMPUTE
#include "context.h"
#include "../../native/assets/page_vulkan.h"
#include "monitor.h"

static void blit(void* ctx, uint32_t src, uint32_t dst, uint32_t size) {
    if (src == UINT32_MAX) {
        const PortPacket* p = ctx;
        storage_upload(5, p->input[5], dst, size);
    } else {
        VkBufferCopy part = {src, dst, size};
        vk.CmdCopyBuffer(vk.cmd, vk.retired.object, vk.io[5].object, 1, &part);
    }
}

static bool atlas_buffer(const PortPacket* p, uint32_t size, bool fresh, BufferMetrics* bytes) {
    Storage* s = &vk.io[5];
    TexDelta plan = p->updates;
    if (!s->object || !tex_matches(plan, vk.atlas, vk.texels) || (fresh && !tex_pair(plan, size)))
        plan.count = 0;
    if (fresh) {
        if (plan.count) {
            vk.retired = *s;
            *s = (Storage){0};
        }
        if (!storage_allocate(5, size)) {
            if (!vk.retired.object)
                return false;
            storage_release(&vk.retired);
            plan.count = 0;
            if (!storage_allocate(5, size))
                return false;
        }
    }
    bytes->texture = s->size;
    if (size && (fresh || vk.atlas != p->atlas || vk.texels != size)) {
        TexTraffic work = tex_apply(plan, size, fresh, blit, (void*)p);
        bytes->texture_written = work.written;
        bytes->texture_copied = work.copied;
        bytes->written += work.written;
    }
    return true;
}

/** Keep geometry and textures in local memory. Unified devices can write
 * their storage directly. On discrete GPUs only changed inputs are copied. */
bool compute_buffers(const PortPacket* p) {
    bool reset = !p->data[13][2] && !p->data[9][2] && !p->data[176][3];
    BufferMetrics bytes = {.active = p->pool.active,
                           .resident = p->pool.resident,
                           .capacity = p->pool.capacity,
                           .budget = p->pool.budget,
                           .hits = p->pool.hits,
                           .evictions = p->pool.evictions};
    for (int i = 0; i < GPU_BUFFERS; i++) {
        uint32_t n = p->bytes[i];
        /** WGSL requires space for the first runtime-array element on empty scenes. */
        uint32_t allocation = i == 4 ? TVT_MARK_WORDS * 4 + (n ? n : 4) : n;
        Storage* s = &vk.io[i];
        bool reclaim = (i == 1 && port_pressure.reclaimable) || (i == 5 && p->updates.previous);
        bool fresh = (reclaim && s->size > n + 4095) || storage_resize(i, allocation, reset);
        bytes.used += allocation;
        if (i == 5) {
            if (!atlas_buffer(p, n, fresh, &bytes))
                return false;
            continue;
        }
        if (fresh && !storage_allocate(i, allocation))
            return false;
        if (i == 4 && p->feedback_bytes && !p->data[13][2]) {
            storage_upload(4, NULL, 0, p->feedback_bytes);
            bytes.written += p->feedback_bytes;
        }
        if (i < 5)
            bytes.scene += s->size;
        else
            bytes.film += s->size;
        if (i >= 6 || !n)
            continue;
        if (!fresh && i > 0 && i < 5 && vk.geometry == p->geometry)
            continue;
        if (!fresh && i > 0 && p->motion.previous && p->motion.previous == vk.geometry &&
            !p->pool.active) {
            /** Refit preserves the entire face permutation. */
            if (i == 4)
                continue;
            MeshWrites edits = p->motion.buffer[i - 1];
            for (uint32_t j = 0; j < edits.count; ++j) {
                PageSpan part = edits.writes[j];
                if (!part.bytes || part.bytes > n || part.start > n - part.bytes)
                    return false;
                storage_upload(i, p->input[i], part.start, part.bytes);
                bytes.written += part.bytes;
                if (i == 1)
                    bytes.vertex_bytes += part.bytes;
            }
        } else if (i == 1 && p->pool.active && !fresh) {
            for (uint32_t j = 0; j < p->pool.count; ++j) {
                PageSpan part = p->pool.writes[j];
                if (!part.bytes || part.bytes > n || part.start > n - part.bytes)
                    return false;
                storage_upload(i, p->input[i], part.start, part.bytes);
                bytes.written += part.bytes;
                bytes.vertex_bytes += part.bytes;
            }
        } else {
            storage_upload(i, p->input[i], 0, n);
            bytes.written += n;
            if (i == 1)
                bytes.vertex_bytes = n;
        }
    }
    const uint32_t scratch = p->data[184][3] ? p->width * p->height * 4 : 64;
    if (storage_resize(GPU_BUFFERS, scratch, reset) && !storage_allocate(GPU_BUFFERS, scratch))
        return false;
    if (p->data[184][3])
        bytes.used += scratch;
    bytes.film += vk.io[GPU_BUFFERS].size;
    bytes.total = bytes.scene + bytes.texture + bytes.film;
    if (vk.heap_feedback && port_pressure.samples % 30 == 0)
        tv_query(&port_pressure, vk.gpu, vk.io[1].heap, vk.GetPhysicalDeviceMemoryProperties2);
    tv_measure(&port_pressure, vk.max_range, bytes.total, vk.io[1].size,
               (uint64_t)p->pool.capacity * 96 * 48);
    metrics.buffers = bytes;
    vk.geometry = p->geometry;
    vk.atlas = p->atlas;
    vk.texels = p->bytes[5];
    return true;
}
#endif
