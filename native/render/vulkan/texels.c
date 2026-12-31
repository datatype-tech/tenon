#include "gpu.h"

typedef struct {
    Gpu* gpu;
    VkBuffer old;
    const uint8_t* source;
} Migration;

static void update(void* ctx, uint32_t src, uint32_t dst, uint32_t bytes) {
    Migration* m = ctx;
    if (src == UINT32_MAX) {
        memcpy((uint8_t*)m->gpu->texels.mapped + dst, m->source + dst, bytes);
    } else {
        VkBufferCopy copy = {src, dst, bytes};
        vkCmdCopyBuffer(m->gpu->cmd, m->old, m->gpu->texels.buffer, 1, &copy);
    }
}

static void visibility(Gpu* g) {
    VkMemoryBarrier barrier = {.sType = VK_STRUCTURE_TYPE_MEMORY_BARRIER,
                               .srcAccessMask = VK_ACCESS_TRANSFER_WRITE_BIT,
                               .dstAccessMask =
                                   VK_ACCESS_TRANSFER_READ_BIT | VK_ACCESS_SHADER_READ_BIT};
    vkCmdPipelineBarrier(g->cmd, VK_PIPELINE_STAGE_TRANSFER_BIT, VK_PIPELINE_STAGE_ALL_COMMANDS_BIT,
                         0, 1, &barrier, 0, NULL, 0, NULL);
}

bool buffer_texels(Gpu* g, const Frame* f) {
    Buffer *b = &g->texels, old = {0};
    uint32_t size = f->texel_count * 4;
    if (b->buffer && b->valid == size && g->texel_revision == f->texel_revision)
        return true;
    bool fresh = !b->buffer || b->size < size || b->size > size + 4095;
    TexDelta plan = f->updates;
    if (!size || !b->buffer || !tex_matches(plan, g->texel_revision, (uint32_t)b->valid) ||
        (fresh && !tex_pair(plan, size)))
        plan.count = 0;
    g->texel_revision = 0;
    VkBufferUsageFlags flags = VK_BUFFER_USAGE_STORAGE_BUFFER_BIT |
                               VK_BUFFER_USAGE_TRANSFER_SRC_BIT | VK_BUFFER_USAGE_TRANSFER_DST_BIT;
    if (fresh) {
        if (plan.count) {
            old = *b;
            *b = (Buffer){0};
        } else {
            buffer_free(&g->d, b);
        }
        if (!buffer_create(&g->d, b, size ? size : 4, flags, true)) {
            if (!old.buffer)
                return false;
            /** A tight heap may only fit the new buffer after releasing the old one. */
            buffer_free(&g->d, &old);
            plan.count = 0;
            if (!buffer_create(&g->d, b, size, flags, true))
                return false;
        }
    }
    if (old.buffer && !commands_begin(g)) {
        buffer_free(&g->d, &old);
        return false;
    }
    Migration m = {g, old.buffer, (const uint8_t*)f->texels};
    TexTraffic work = tex_apply(plan, size, fresh, update, &m);
    bool ok = !work.written || buffer_sync(&g->d, b, false);
    if (old.buffer) {
        visibility(g);
        gpu_time_mark(g, TIME_TEXTURE);
        ok = ok && commands_submit(g);
        buffer_free(&g->d, &old);
    }
    if (!ok)
        return false;
    b->valid = size;
    b->written = work.written;
    g->texel_copied = work.copied;
    g->texel_revision = f->texel_revision;
    return true;
}
