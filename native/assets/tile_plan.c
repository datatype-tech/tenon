#include "tiled.h"
#include <math.h>

/** Keep disjoint views separate. An interval whose end is smaller than
 * its start wraps through 1/0. Heavy instancing falls back to full coverage. */
void tvt_require(TvtWindow* t, TvtArea r) {
    for (unsigned i = 0; i < t->area_count; ++i) {
        TvtArea a = t->areas[i];
        if (a.u0 == 0 && a.v0 == 0 && a.u1 == 1 && a.v1 == 1)
            return;
        if (a.u0 == r.u0 && a.u1 == r.u1 && a.v0 == r.v0 && a.v1 == r.v1)
            return;
    }
    if (t->area_count == sizeof(t->areas) / sizeof(*t->areas)) {
        t->areas[0] = (TvtArea){0, 0, 1, 1};
        t->area_count = 1;
    } else {
        t->areas[t->area_count++] = r;
    }
}

int32_t tenon_texture_focus(int64_t id, int32_t material, int32_t pixels, double u, double v,
                            double radius) {
    Atlas* a = get_atlas(id);
    if (!a || !a->pool || (unsigned)material >= MAX_MATERIALS || (unsigned)pixels > 8192 ||
        !(u >= 0 && u <= 1 && v >= 0 && v <= 1 && radius >= 0 && radius <= 1))
        return 0;
    tvt_observe(a, (unsigned)material, (unsigned)pixels);
    for (unsigned s = 0; pixels && s < MAP_COUNT; ++s) {
        TvtImage* img = tvt_bound(a, (unsigned)material, s);
        if (!img)
            continue;
        if (img->tiles) {
            TvtArea r = {fmax(0, u - radius), fmax(0, v - radius), fmin(1, u + radius),
                         fmin(1, v + radius)};
            for (unsigned l = 0; l < img->h.root; ++l)
                tvt_require(&img->tiles->window[l], r);
        }
        if (img->demand < (unsigned)pixels)
            img->demand = (unsigned)pixels;
    }
    return 1;
}

/** Include both bilinear taps and the opposite edge of a repeating map. */
static bool covers(uint32_t cell, uint32_t width, double from, double to) {
    uint32_t start = cell * TVT_EDGE, end = start + tile_span(width, cell);
    double low = from * width - .5, high = to * width + .5;
    if (to < from)
        return low < end || high >= start;
    return (low < end && high >= start) || (low < 0 && end == width) || (high >= width && !start);
}

static int compare(const void* a, const void* b) {
    const TvtRequest *x = a, *y = b;
    if (x->score != y->score)
        return x->score > y->score ? -1 : 1;
    return (int)x->index - (int)y->index;
}

void tvt_tile_plan(TexPool* pool, TvtImage* img) {
    TvtTiles* t = img->tiles;
    t->requests = t->kept = t->next = 0;
    t->start = t->resume;
    t->resume = 0;
    for (uint32_t i = 0; i < t->count; ++i) {
        TvtPage* page = t->pages + i;
        uint32_t id = t->base + i;
        bool sampled = t->feedback && (pool->feedback->marks[id / 32] & (1u << (id & 31)));
        pool->sampled += sampled;
        page->selected = page->wanted = false;
        const TvtWindow* view = t->window + page->level;
        if (page->failed || !view->area_count)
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
        for (unsigned j = 0; j < view->area_count; ++j) {
            TvtArea a = view->areas[j];
            if (covers(x, m.width, a.u0, a.u1) && covers(y, m.height, a.v0, a.v1)) {
                /** Respect the new frame's frustum, manual focus and level limits. Within
                 * that set an actual sample wins over any speculative request. */
                if (sampled) {
                    score += 1u << 30;
                    ++pool->prioritized;
                }
                page->wanted = true;
                t->order[t->requests++] = (TvtRequest){i, score};
                break;
            }
        }
    }
    for (unsigned l = 0; l < img->h.root; ++l)
        t->window[l].area_count = 0;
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
