#include "display.h"
#include <stdlib.h>

typedef struct HudPipeline {
    ScreenKernel kernel;
    Surface mixed;
    Buffer commands, mask;
    VkDeviceSize bytes;
    bool alpha, pending;
} HudPipeline;

void hud_destroy(Gpu* g, ToneMap* t) {
    HudPipeline* h = t->hud;
    if (!h)
        return;
    g->d.surface_bytes -= h->bytes;
    screen_kernel_destroy(g->d.device, &h->kernel);
    surface_free(&g->d, &h->mixed);
    buffer_free(&g->d, &h->commands);
    buffer_free(&g->d, &h->mask);
    free(h);
    t->hud = NULL;
    t->layers.composed = false;
}

Surface* hud_result(ToneMap* t) {
    return t->layers.composed ? &t->hud->mixed : &t->rgba;
}

/** Stage the draw list only. The optional coverage buffer is never mapped to the CPU. */
static bool prepare(Gpu* g, ToneMap* t, bool alpha) {
    HudQueue* q = &t->layers;
    VkDeviceSize size = sizeof(uint32_t) * q->capacity;
    VkDeviceSize mask = alpha ? align_up(q->width, 4) * q->height : 4;
    VkDeviceSize max = g->d.properties.limits.maxStorageBufferRange;
    if (size > max || mask > max)
        return false;
    if (!t->hud)
        t->hud = calloc(1, sizeof(*t->hud));
    HudPipeline* h = t->hud;
    if (!h || (!h->kernel.pipeline && !screen_kernel_create(g, &h->kernel, true)) ||
        (!h->mixed.image &&
         !surface_create(&g->d, &h->mixed, t->rgba.format, 0, true, q->width, q->height)))
        return false;
    VkBufferUsageFlags storage = VK_BUFFER_USAGE_STORAGE_BUFFER_BIT;
    if (!buffer_create(&g->d, &h->commands, size, storage, true) ||
        !buffer_create(&g->d, &h->mask, mask, storage | VK_BUFFER_USAGE_TRANSFER_SRC_BIT, false))
        return false;
    g->d.surface_bytes -= h->bytes;
    h->bytes = h->commands.size + h->mask.size;
    g->d.surface_bytes += h->bytes;
    screen_kernel_attach(g->d.device, &h->kernel, &t->rgba, &h->mixed, &h->commands, &h->mask);
    return buffer_changed(&g->d, &h->commands, q->data, sizeof(uint32_t) * q->size, 4096);
}

/** Keep the original color available for NGX and for an eventual lossless host replay. */
bool hud_stage(Gpu* g, ToneMap* t, bool alpha) {
    HudQueue* q = &t->layers;
    if (!q->recording || !q->draws || (q->composed && !q->dirty && (!alpha || t->hud->alpha)))
        return true;
    if (!t->ready || q->width != t->rgba.extent.width || q->height != t->rgba.extent.height)
        return false;
    if (!prepare(g, t, alpha)) {
        hud_destroy(g, t);
        return false;
    }
    t->hud->alpha = alpha;
    t->hud->pending = true;
    return true;
}

/** Record into the first interpolation or swapchain submission to avoid an extra fence. */
void hud_encode(Gpu* g, ToneMap* t) {
    HudQueue* q = &t->layers;
    HudPipeline* h = t->hud;
    if (!q->recording || !q->draws || !h || !h->pending)
        return;
    surface_read_general(g, &t->rgba, true);
    surface_target(g, &h->mixed);
    ScreenKernel* k = &h->kernel;
    uint32_t settings[] = {q->columns, h->alpha};
    vkCmdBindPipeline(g->cmd, VK_PIPELINE_BIND_POINT_COMPUTE, k->pipeline);
    vkCmdBindDescriptorSets(g->cmd, VK_PIPELINE_BIND_POINT_COMPUTE, k->layout, 0, 1, &k->set, 0,
                            NULL);
    vkCmdPushConstants(g->cmd, k->layout, VK_SHADER_STAGE_COMPUTE_BIT, 0, sizeof(settings),
                       settings);
    vkCmdDispatch(g->cmd, (q->width + 31) / 32, (q->height + 7) / 8, 1);
    surface_read_general(g, &t->rgba, false);
    surface_blit_output(g, &h->mixed);
    gpu_time_mark(g, TIME_HUD);
    if (g->profile.pool)
        g->profile.hud_bytes += h->commands.written;
    if (getenv("TENON_NGX_TRACE"))
        fprintf(stderr, "Tenon Vulkan HUD: draws=%u uploaded=%zu alpha=%d\n", q->draws,
                h->commands.written, h->alpha);
    h->pending = q->dirty = false;
    q->composed = true;
}

bool hud_alpha(Gpu* g, ToneMap* t, Surface* alpha) {
    if (!t->layers.composed || !t->hud->alpha || alpha->format != VK_FORMAT_R8_UNORM ||
        alpha->extent.width != t->layers.width || alpha->extent.height != t->layers.height)
        return false;
    surface_copy_alpha(g, alpha, &t->hud->mask);
    return true;
}
