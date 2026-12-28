#include "mipstream.h"

void tvt_release(TexPool* p) {
    if (!p)
        return;
    for (uint32_t i = 0; i < p->n; ++i)
        tvt_close(p->images[i]);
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
        uint32_t roots = (uint32_t)mip_size(img->mips[img->level].width, img->mips[img->level].height);
        if (roots + p->roots > MAX_TEXELS - a->count) {
            tvt_close(img);
            return 0;
        }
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
    Atlas* a = get_atlas(id);
    if (!a || !a->pool || (unsigned)material >= MAX_MATERIALS || (unsigned)pixels > 8192)
        return 0;
    for (unsigned s = 0; s < MAP_COUNT; ++s) {
        TvtImage* img = a->pool->links[material][s];
        if (img && img->demand < (unsigned)pixels)
            img->demand = (unsigned)pixels;
    }
    return 1;
}

bool tvt_join(Atlas* a) {
    TexPool* p = a->pool;
    if (p->resident > MAX_TEXELS - a->count)
        return false;
    uint32_t count = a->count + p->resident;
    uint32_t* merged = realloc(p->joined, count * sizeof(*merged));
    if (!merged)
        return false;
    if (a->count)
        memcpy(merged, a->pixels, a->count * 4);
    p->joined = merged;
    p->count = count;
    p->original = a->count;
    uint32_t cursor = a->count;
    for (unsigned i = 0; i < p->n; ++i) {
        TvtImage* img = p->images[i];
        img->offset = cursor;
        for (unsigned l = img->level; l < img->h.levels; ++l) {
            uint32_t size = tvt_pixels(img, l);
            memcpy(merged + cursor, img->mips[l].pixels, size * 4);
            cursor += size;
        }
    }
    for (unsigned m = 0; m < MAX_MATERIALS; ++m)
        for (unsigned s = 0; s < MAP_COUNT; ++s) {
            TvtImage* img = p->links[m][s];
            if (img) {
                TvtMip mip = img->mips[img->level];
                Texture* t = &a->maps[m][s];
                *t = (Texture){img->offset, mip.width, mip.height, t->flags | MAP_PROJECT};
            }
        }
    p->dirty = false;
    atlas_changed(a);
    return true;
}

int64_t tenon_texture_metric(int64_t id, int32_t key) {
    Atlas* a = get_atlas(id);
    if (!a || (unsigned)key > 11)
        return -1;
    TexPool* p = a->pool;
    if (!p)
        return 0;
    const uint64_t data[] = {p->resident * 4, p->budget * 4, p->read, p->promotions,
                             p->drops, p->pending, p->spent, p->n, p->failures, p->limited,
                             p->roots * 4, p->cursor};
    return (int64_t)data[key];
}

int32_t tenon_texture_level(int64_t id, int32_t material, int32_t slot) {
    Atlas* a = get_atlas(id);
    if (!a || !a->pool || (unsigned)material >= MAX_MATERIALS || (unsigned)slot >= MAP_COUNT)
        return -1;
    TvtImage* img = a->pool->links[material][slot];
    return img ? (int32_t)img->level : -1;
}
