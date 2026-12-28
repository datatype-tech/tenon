#include "tiled.h"
#include <math.h>

// References sharing one texture also share one conservative visible region.
static void require(TvtTiles* t, double u, double v, double radius) {
    double x = fmax(0, u - radius), y = fmax(0, v - radius);
    double z = fmin(1, u + radius), w = fmin(1, v + radius);
    t->min_u = t->active ? fmin(t->min_u, x) : x;
    t->min_v = t->active ? fmin(t->min_v, y) : y;
    t->max_u = t->active ? fmax(t->max_u, z) : z;
    t->max_v = t->active ? fmax(t->max_v, w) : w;
    t->active = true;
}

int32_t tenon_texture_focus(int64_t id, int32_t material, int32_t pixels, double u, double v,
                            double radius) {
    Atlas* a = get_atlas(id);
    if (!a || !a->pool || (unsigned)material >= MAX_MATERIALS || (unsigned)pixels > 8192 ||
        !(u >= 0 && u <= 1 && v >= 0 && v <= 1 && radius >= 0 && radius <= 1))
        return 0;
    for (unsigned s = 0; pixels && s < MAP_COUNT; ++s) {
        TvtImage* img = a->pool->links[material][s];
        if (!img)
            continue;
        if (img->tiles)
            require(img->tiles, u, v, radius);
        if (img->demand < (unsigned)pixels)
            img->demand = (unsigned)pixels;
    }
    return 1;
}

// Include both bilinear taps and the opposite edge of a repeating map.
static bool covers(uint32_t cell, uint32_t width, double from, double to) {
    uint32_t start = cell * TVT_EDGE, end = start + tile_span(width, cell);
    double low = from * width - .5, high = to * width + .5;
    return (low < end && high >= start) || (low < 0 && end == width) ||
           (high >= width && !start);
}

static int compare(const void* a, const void* b) {
    const TvtRequest *x = a, *y = b;
    if (x->score != y->score)
        return x->score > y->score ? -1 : 1;
    return (int)x->index - (int)y->index;
}

void tvt_tile_plan(TvtImage* img) {
    TvtTiles* t = img->tiles;
    t->requests = t->kept = t->next = 0;
    t->start = t->resume;
    t->resume = 0;
    for (uint32_t i = 0; i < t->count; ++i) {
        TvtPage* page = t->pages + i;
        page->selected = false;
        if (page->failed || !t->active)
            continue;
        TvtMip next = img->mips[page->level + 1];
        uint32_t edge = next.width > next.height ? next.width : next.height;
        uint32_t score = img->demand * 65536u / edge;
        if (page->pixels)
            score += score / 8;
        if (score <= 65536)
            continue;
        TvtMip m = img->mips[page->level];
        uint32_t cols = tile_edge(m.width);
        uint32_t x = (i - m.key) % cols, y = (i - m.key) / cols;
        if (covers(x, m.width, t->min_u, t->max_u) && covers(y, m.height, t->min_v, t->max_v))
            t->order[t->requests++] = (TvtRequest){i, score};
    }
    t->active = false;
    qsort(t->order, t->requests, sizeof(TvtRequest), compare);
}

void tvt_tile_drop(TexPool* pool, TvtImage* img) {
    TvtTiles* t = img->tiles;
    pool->denied += t->requests - t->kept;
    for (uint32_t i = 0; i < t->count; ++i) {
        TvtPage* page = t->pages + i;
        if (page->selected || !page->pixels)
            continue;
        free(page->pixels);
        page->pixels = NULL;
        page->offset = 0;
        pool->resident -= page->cells;
        ++pool->drops;
        pool->dirty = true;
    }
}

uint32_t tvt_tile_score(TvtTiles* t) {
    while (t->next < t->kept) {
        TvtRequest req = t->order[(t->start + t->next) % t->kept];
        if (!t->pages[req.index].pixels)
            return req.score;
        ++t->next;
    }
    return 0;
}

uint32_t tvt_tile_pending(TexPool* pool, TvtImage* img) {
    TvtTiles* t = img->tiles;
    uint32_t pending = 0;
    t->finest = img->h.root;
    for (uint32_t i = 0; i < t->kept; ++i) {
        TvtPage* page = t->pages + t->order[i].index;
        if (page->pixels) {
            ++pool->loaded;
            if (page->level < t->finest)
                t->finest = page->level;
        } else if (!page->failed) {
            ++pending;
        }
    }
    pool->wanted += pending;
    return pending != 0;
}
