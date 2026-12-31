#include "paint_runtime.h"
#include <math.h>

/** Walk backwards once to discard all nodes which cannot reach a connected output. */
bool paint_prepare(PaintPlan* plan, const PaintGraph* graph, const int* links, bool* sampled) {
    uint8_t* used = plan->affects;
    for (int i = 0; i < 7; ++i) {
        if (links[i] < 0 || links[i] > graph->length)
            return false;
        if (links[i])
            used[links[i]] |= (uint8_t)(1u << paint_slot(i));
    }
    plan->graph = graph;
    for (int i = graph->length; i > 0; --i) {
        const PaintNode* n = graph->code + i;
        /** Require valid image bindings even for a disconnected sampler. */
        if (n->op >= P_ALBEDO)
            sampled[n->op == P_MASK ? 0 : n->op - P_ALBEDO] = true;
        if (!used[i])
            continue;
        used[n->a] |= used[i];
        used[n->b] |= used[i];
        used[n->c] |= used[i];
    }
    for (int i = 1; i <= graph->length; ++i)
        if (used[i])
            plan->order[plan->count++] = (uint8_t)i;
    for (int i = 0; i < 256; ++i) {
        float x = i / 255.0f;
        plan->linear[i] = x <= 0.04045f ? x / 12.92f : powf((x + 0.055f) / 1.055f, 2.4f);
    }
    return plan->count > 0;
}

/** Reserve all layers before publishing the first one. Capture immutable input views after
 * the last possible realloc so graphs may read and replace the same map. */
int32_t tenon_texture_bake(int64_t id, int32_t material, int32_t size, int32_t color,
                           int32_t metallic, int32_t roughness, int32_t emission, int32_t height,
                           int32_t occlusion, int32_t opacity) {
    Atlas* a = get_atlas(id);
    if (!a || (unsigned)material >= MAX_MATERIALS || a->pending || a->written || size < 32 ||
        size > 512 || (size & (size - 1)))
        return 0;
    PaintPlan plan = {0};
    int links[] = {color, metallic, roughness, emission, height, occlusion, opacity};
    bool sampled[MAP_COUNT] = {false};
    if (!paint_prepare(&plan, &a->paint, links, sampled))
        return 0;
    bool active[] = {color || opacity, metallic || roughness, emission, height, occlusion};
    Texture* slots = a->maps[material];
    uint32_t layers = 0, span = (uint32_t)mip_size(size, size);
    for (int i = 0; i < MAP_COUNT; ++i) {
        if ((active[i] || sampled[i]) && a->pool && a->pool->links[material][i])
            return 0;
        if ((sampled[i] && !slots[i].width) || (i >= 3 && active[i] && slots[i].width))
            return 0;
        layers += active[i];
    }
    if (!atlas_reserve(a, layers * span))
        return 0;
    float* field = height ? paint_scratch(a, size) : NULL;
    if (height && !field)
        return 0;
    for (int i = 0; i < 3; ++i) {
        Texture t = slots[i];
        if (t.width && (sampled[i] || active[i]))
            plan.inputs[i] = (PaintImage){a->pixels + t.offset, t.width, t.height};
    }
    if (!paint_capture(a, material, &plan, links, size))
        return 0;
    uint32_t* maps[MAP_COUNT] = {0};
    for (int i = 0; i < MAP_COUNT; ++i) {
        if (!active[i])
            continue;
        maps[i] = a->pixels + a->count;
        unsigned flags = (slots[i].flags & MAP_ALPHA) | MAP_PROJECT | MAP_CHART;
        slots[i] = (Texture){a->count, (uint32_t)size, (uint32_t)size, flags};
        a->queue[a->pending++] = (DecodedImage){a->count, size, size, span, i == 0 || i == 2};
        a->count += span;
    }
    paint_draw(&plan, links, maps, field, size);
    return 1;
}
