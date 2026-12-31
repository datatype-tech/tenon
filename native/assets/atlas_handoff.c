#include "atlas.h"
#include <stdlib.h>

/** In a corridor, two regions often request exactly the same static textures
 * in a different order. When the old scene retires, keep its allocation and
 * remap the new scene's descriptors instead of shuffling pixels on the GPU. */
static bool covered(const Atlas* old, const Atlas* next) {
    if (old->pool || next->pool || old->pending || next->pending || old->written || next->written ||
        !old->count || old->count != next->count || next->baked.layout.width)
        return false;
    TexDelta plan = next->inherited;
    if (!tex_matches(plan, old->revision, old->count * 4u))
        return false;
    uint32_t end = 0;
    for (uint32_t i = 0; i < plan.count; ++i) {
        TexKeep keep = plan.ranges[i];
        if (keep.dst != end || !keep.bytes || keep.bytes > plan.bytes - end ||
            keep.src > plan.bytes - keep.bytes)
            return false;
        end += keep.bytes;
    }
    return end == plan.bytes;
}

static bool move(Texture* t, TexDelta plan, bool dome, bool commit) {
    if (!t->width)
        return true;
    uint32_t start = t->offset * 4u;
    uint32_t lo = 0, hi = plan.count;
    while (lo < hi) {
        uint32_t mid = lo + (hi - lo) / 2;
        if (plan.ranges[mid].dst < start)
            lo = mid + 1;
        else
            hi = mid;
    }
    if (lo >= plan.count || plan.ranges[lo].dst != start)
        return false;
    TexKeep r = plan.ranges[lo];
    size_t pixels = mip_size(t->width, t->height);
    size_t cdf = dome && t->flags ? t->height * (t->width + 1u) : 0;
    if ((pixels + cdf) * 4 != r.bytes || (cdf && t->flags != t->offset + pixels))
        return false;
    if (commit) {
        t->offset = r.src / 4;
        if (cdf)
            t->flags = t->offset + (uint32_t)pixels;
    }
    return true;
}

static bool layout(Atlas* a, bool commit) {
    if (!move(&a->dome.image, a->inherited, true, commit))
        return false;
    for (FileImage* f = a->files; f; f = f->next)
        if (!move(&f->image, a->inherited, false, commit))
            return false;
    for (unsigned i = 0; i < MAX_MATERIALS; ++i)
        for (unsigned j = 0; j < MAP_COUNT; ++j)
            if (!move(&a->maps[i][j], a->inherited, false, commit))
                return false;
    return true;
}

void tenon_texture_retire(int64_t previous, int64_t successor) {
    Atlas* old = get_atlas(previous);
    Atlas* next = get_atlas(successor);
    if (!old || old == next)
        return;
    /** Validate the entire descriptor set before making any visible change.
     * Partial reuse keeps its original transfer plan and CPU backup. */
    if (next && covered(old, next) && layout(next, false)) {
        layout(next, true);
        free(next->pixels);
        next->pixels = old->pixels;
        next->capacity = old->capacity;
        next->revision = old->revision;
        next->inherited = (TexDelta){0};
        old->pixels = NULL;
    }
    tenon_texture_release(previous);
}
