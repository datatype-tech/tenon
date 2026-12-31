#include "paint_runtime.h"

/** Validate the original output layout before changing the graph or publishing a single byte.
 * Height and occlusion, packed metal/roughness, and the two RGBA pairs are independent.
 */
static bool destinations(const Atlas* a, const PaintInstance* live, int material, unsigned changed,
                         uint32_t** maps, uint32_t span) {
    unsigned active = 0;
    for (int i = 0; i < 7; ++i)
        if (live->links[i])
            active |= 1u << paint_slot(i);
    uint32_t offset = live->start;
    for (int i = 0; i < MAP_COUNT; ++i) {
        if (!(active & (1u << i)))
            continue;
        if (changed & (1u << i)) {
            Texture t = a->maps[material][i];
            if (t.offset != offset || t.width != live->size || t.height != live->size ||
                offset > a->count || span > a->count - offset)
                return false;
            maps[i] = a->pixels + offset;
        }
        offset += span;
    }
    return true;
}

/** Describe unchanged spans so an existing CPU shadow and GPU binding can skip those bytes.
 * A streamed atlas has a second buffer. Mirror only the modified mip chains into its prefix.
 */
static void publish(Atlas* a, uint32_t** maps, uint32_t span) {
    TexPool* pool = a->pool && a->pool->joined ? a->pool : NULL;
    TexKeep* ranges = pool ? pool->ranges : a->keeps;
    TexDelta* delta = pool ? &pool->updates : &a->inherited;
    uint32_t size = atlas_size(a) * 4u;
    *delta = (TexDelta){ranges, 0, a->revision, size};
    uint32_t cursor = 0;
    for (int i = 0; i < MAP_COUNT; ++i) {
        if (!maps[i])
            continue;
        uint32_t offset = (uint32_t)(maps[i] - a->pixels);
        if (pool)
            memcpy(pool->joined + offset, maps[i], span * 4u);
        uint32_t start = offset * 4u;
        if (start > cursor)
            ranges[delta->count++] = (TexKeep){cursor, cursor, start - cursor};
        cursor = start + span * 4u;
    }
    if (size > cursor)
        ranges[delta->count++] = (TexKeep){cursor, cursor, size - cursor};
    atlas_changed(a);
}

bool paint_update(Atlas* a, int material, PaintInstance* live, unsigned changed) {
    if (a->pool && a->pool->joined && a->pool->original != a->count)
        return false;
    uint32_t side = live->size, span = (uint32_t)mip_size(side, side);
    uint32_t* maps[MAP_COUNT] = {0};
    if (!destinations(a, live, material, changed, maps, span))
        return false;
    int links[7];
    for (int i = 0; i < 7; ++i)
        links[i] = maps[paint_slot(i)] ? live->links[i] : 0;
    bool sampled[MAP_COUNT] = {false};
    PaintPlan plan = {0};
    if (!paint_prepare(&plan, &live->graph, links, sampled))
        return false;
    for (int i = 0; i < 3; ++i) {
        Texture t = live->inputs[i];
        if (t.width)
            plan.inputs[i] = (PaintImage){a->pixels + t.offset, t.width, t.height};
    }
    float* field = links[4] ? paint_scratch(a, (int)side) : NULL;
    if (links[4] && !field)
        return false;
    for (int i = 1; i <= live->graph.length; ++i)
        live->graph.code[i].value = live->next[i];
    paint_draw(&plan, links, maps, field, (int)side);
    for (int i = 0; i < MAP_COUNT; ++i) {
        if (!maps[i])
            continue;
        uint32_t offset = (uint32_t)(maps[i] - a->pixels);
        a->queue[a->pending++] = (DecodedImage){offset, side, side, span, i == 0 || i == 2};
    }
    atlas_filter(a);
    publish(a, maps, span);
    return true;
}
