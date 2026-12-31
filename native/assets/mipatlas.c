#include "tiled.h"

void tvt_release(TexPool* p) {
    if (!p)
        return;
    for (uint32_t i = 0; i < p->n; ++i)
        tvt_close(p->images[i]);
    page_feedback_bind(&p->feedback, NULL);
    free(p->joined);
    free(p);
}

int32_t tenon_texture_stream(int64_t id, int32_t material, int32_t slot, const char* path) {
    Atlas* a = get_atlas(id);
    if (!a || a->pending || (unsigned)material >= MAX_MATERIALS || (unsigned)slot >= MAP_COUNT ||
        !path || !*path || a->maps[material][slot].width)
        return 0;
    if (!a->pool && !(a->pool = calloc(1, sizeof(TexPool))))
        return 0;
    TexPool* p = a->pool;
    if (p->links[material][slot])
        return 0;
    bool srgb = slot == 0 || slot == 2;
    TvtImage* img = NULL;
    for (uint32_t i = 0; i < p->n; ++i)
        if (!strcmp(p->images[i]->path, path))
            img = p->images[i];
    if (!img) {
        img = tvt_open(path, srgb);
        if (!img)
            return 0;
        uint32_t roots =
            (uint32_t)mip_size(img->mips[img->level].width, img->mips[img->level].height);
        unsigned pages = img->tiles ? img->tiles->count : 0;
        roots += pages;
        if (roots + p->roots > MAX_TEXELS - a->count || pages + p->pages > TVT_PAGES) {
            tvt_close(img);
            return 0;
        }
        if (img->tiles) {
            img->tiles->base = p->pages;
            img->tiles->image = p->n;
            img->tiles->material = (unsigned)material;
            img->tiles->slot = (unsigned)slot;
        }
        p->pages += pages;
        p->roots += roots;
        p->resident += roots;
        p->images[p->n++] = img;
    }
    if (img->h.srgb != srgb)
        return 0;
    p->links[material][slot] = img;
    p->dirty = true;
    return 1;
}

int32_t tenon_texture_demand(int64_t id, int32_t material, int32_t pixels) {
    return tenon_texture_focus(id, material, pixels, .5, .5, 1);
}

TexDelta atlas_delta(const Atlas* a) {
    if (a && a->pool && a->pool->joined)
        return a->pool->updates;
    return a ? a->inherited : (TexDelta){0};
}

void tvt_keep(TexPool* p, uint32_t from, uint32_t to, uint32_t count) {
    if (!count)
        return;
    TexKeep* last = p->ranges + p->updates.count;
    if (p->updates.count && last[-1].src + last[-1].bytes == from * 4 &&
        last[-1].dst + last[-1].bytes == to * 4) {
        last[-1].bytes += count * 4;
    } else if (p->updates.count < sizeof(p->ranges) / sizeof(*p->ranges)) {
        /** Overflow is safe. Unlisted spans are sent from the host. */
        *last = (TexKeep){from * 4, to * 4, count * 4};
        ++p->updates.count;
    }
}

bool tvt_join(Atlas* a) {
    TexPool* p = a->pool;
    if (p->resident > MAX_TEXELS - a->count)
        return false;
    uint32_t count = a->count + p->resident;
    bool first = !p->joined;
    uint32_t* merged = realloc(p->joined, count * sizeof(*merged));
    if (!merged)
        return false;
    p->updates = (TexDelta){p->ranges, 0, a->revision, (first ? a->count : p->count) * 4};
    if (a->count && (first || p->original != a->count))
        memcpy(merged, a->pixels, a->count * 4);
    if (first || p->original == a->count)
        tvt_keep(p, 0, 0, a->count);
    p->joined = merged;
    p->count = count;
    p->original = a->count;
    uint32_t cursor = a->count;
    for (unsigned i = 0; i < p->n; ++i) {
        TvtImage* img = p->images[i];
        if (img->tiles) {
            cursor = tvt_tile_join(p, img, cursor);
            continue;
        }
        TvtMip top = img->mips[img->level];
        uint32_t total = (uint32_t)mip_size(top.width, top.height);
        /** Both incarnations end with the same immutable coarse levels. */
        uint32_t overlap = total < img->published ? total : img->published;
        uint32_t old = img->offset + img->published - overlap;
        uint32_t next = cursor + total - overlap;
        tvt_keep(p, old, next, overlap);
        img->offset = cursor;
        img->published = total;
        for (unsigned l = img->level; l < img->h.levels; ++l) {
            uint32_t size = tvt_pixels(img, l);
            if (old != next || cursor < next)
                memcpy(merged + cursor, img->mips[l].pixels, size * 4);
            cursor += size;
        }
    }
    if (cursor != count)
        return false;
    for (unsigned m = 0; m < MAX_MATERIALS; ++m)
        for (unsigned s = 0; s < MAP_COUNT; ++s) {
            TvtImage* img = p->links[m][s];
            if (img) {
                /** For virtual images keep the original dimensions and texel
                 * footprint. The page table resolves missing detail, even
                 * when the highest resident mip has an odd parent width. */
                TvtMip mip = img->mips[img->tiles ? 0 : img->level];
                Texture* t = &a->maps[m][s];
                *t = (Texture){img->offset, mip.width, mip.height, t->flags | MAP_PROJECT};
                if (img->tiles)
                    t->flags |= MAP_TILED | (img->tiles->feedback ? MAP_FEEDBACK : 0);
            }
        }
    p->dirty = false;
    atlas_changed(a);
    return true;
}

int64_t tenon_texture_metric(int64_t id, int32_t key) {
    Atlas* a = get_atlas(id);
    if (!a || (unsigned)key > 18)
        return -1;
    TexPool* p = a->pool;
    if (!p)
        return 0;
    const uint64_t data[] = {p->resident * 4,
                             p->budget * 4,
                             p->read,
                             p->promotions,
                             p->drops,
                             p->pending,
                             p->spent,
                             p->n,
                             p->failures,
                             p->limited,
                             p->roots * 4,
                             p->cursor,
                             (p->pages + p->headers) * 4,
                             p->loaded,
                             p->wanted,
                             p->denied,
                             p->sampled,
                             p->prioritized,
                             p->feedback ? p->feedback->words * 4 : 0};
    return (int64_t)data[key];
}

int32_t tenon_texture_level(int64_t id, int32_t material, int32_t slot) {
    Atlas* a = get_atlas(id);
    if (!a || !a->pool || (unsigned)material >= MAX_MATERIALS || (unsigned)slot >= MAP_COUNT)
        return -1;
    TvtImage* img = tvt_bound(a, (unsigned)material, (unsigned)slot);
    return img ? (int32_t)(img->tiles ? img->tiles->finest : img->level) : -1;
}
