#include "tiled.h"

/** Prioritize projected pixels per resident texel. A one-eighth preference
 * for loaded levels prevents thrashing at a distance or budget boundary. */
static uint32_t score(const TvtImage* img, uint32_t level) {
    if (level <= img->blocked)
        return 0;
    const TvtMip* m = img->mips + level;
    uint32_t n = m->width > m->height ? m->width : m->height;
    uint32_t ratio = img->demand * 65536 / n;
    return level > img->level ? ratio + ratio / 8 : ratio;
}

static uint32_t rank(const TvtImage* img) {
    TvtTiles* t = img->tiles;
    if (t)
        return t->kept < t->requests ? t->order[t->kept].score : 0;
    return score(img, img->goal);
}

static void sift(TvtImage** queue, uint32_t n, uint32_t i) {
    TvtImage* head = queue[i];
    while (2 * i + 1 < n) {
        uint32_t c = 2 * i + 1;
        if (c + 1 < n && rank(queue[c + 1]) > rank(queue[c]))
            ++c;
        if (rank(head) >= rank(queue[c]))
            break;
        queue[i] = queue[c];
        i = c;
    }
    queue[i] = head;
}

static void plan(TexPool* p) {
    TvtImage* queue[MAX_MATERIALS * MAP_COUNT];
    uint32_t n = p->n, room = p->budget - p->roots;
    p->limited = p->loaded = p->wanted = p->denied = 0;
    p->sampled = p->prioritized = 0;
    for (uint32_t i = 0; i < n; ++i) {
        queue[i] = p->images[i];
        queue[i]->goal = queue[i]->h.root;
        if (queue[i]->tiles)
            tvt_tile_plan(p, queue[i]);
    }
    if (p->feedback)
        memset(p->feedback->marks, 0, p->feedback->words * 4);
    for (uint32_t i = n / 2; i > 0; --i)
        sift(queue, n, i - 1);
    while (n && rank(queue[0]) > 65536) {
        TvtImage* img = queue[0];
        TvtTiles* t = img->tiles;
        TvtPage* page = t ? &t->pages[t->order[t->kept].index] : NULL;
        uint32_t count = page ? page->cells : tvt_pixels(img, img->goal - 1);
        if (count <= room) {
            room -= count;
            if (page) {
                page->selected = true;
                ++t->kept;
            } else {
                --img->goal;
            }
        } else {
            ++p->limited;
            queue[0] = queue[--n];
        }
        if (n)
            sift(queue, n, 0);
    }
    /** Reserve the small tail of every image before promoting any other. */
    for (uint32_t i = 0; i < p->n; ++i) {
        TvtImage* img = p->images[i];
        if (img->tiles)
            tvt_tile_drop(p, img);
        while (img->level < img->goal) {
            p->resident -= tvt_pixels(img, img->level);
            free(img->mips[img->level].pixels);
            img->mips[img->level++].pixels = NULL;
            ++p->drops;
            p->dirty = true;
        }
    }
}

static void cancel(TexPool* p, TvtImage* img) {
    free(img->encoded);
    img->encoded = NULL;
    p->cursor -= img->cursor;
    img->cursor = 0;
    img->waiting = 0;
}

/** A delayed HTTP block cannot occupy the entire frame budget or stop
 * another image from loading. Retry the oldest outstanding request first. */
static TvtImage* pick(TexPool* p) {
    TvtImage* best = NULL;
    uint32_t top = 0;
    for (unsigned i = 0; i < p->n; ++i) {
        TvtImage* img = p->images[i];
        if (!img->tiles && (img->goal >= img->level || img->waiting == p->turn))
            continue;
        uint32_t weight = img->tiles ? tvt_tile_score(img->tiles) : score(img, img->level);
        if (weight && (!best || img->waiting < best->waiting ||
                       (img->waiting == best->waiting && weight > top))) {
            top = weight;
            best = img;
        }
    }
    return best;
}

static bool promote(TexPool* p) {
    ++p->turn;
    if (p->pages)
        memset(p->requested[(p->turn + 1) & 1u], 0, sizeof(p->requested[0]));
    for (unsigned i = 0; i < p->n; ++i) {
        TvtImage* img = p->images[i];
        if (img->goal >= img->level && img->encoded)
            cancel(p, img);
    }
    while (p->spent < p->rate) {
        TvtImage* img = pick(p);
        if (!img)
            break;
        if (img->tiles) {
            if (!tvt_tile_load(p, img))
                return false;
            continue;
        }
        uint32_t i = img->level - 1, length = img->entries[i].length;
        if (!img->encoded && !(img->encoded = malloc(length)))
            return false;
        uint32_t part = length - img->cursor;
        if (part > TVT_BLOCK)
            part = TVT_BLOCK;
        ++p->spent;
        int ready = tvt_block(img, i, img->cursor, img->encoded + img->cursor, part);
        if (!ready) {
            img->waiting = p->turn;
            continue;
        }
        if (ready > 0) {
            img->waiting = 0;
            p->read += part;
            p->cursor += part;
            img->cursor += part;
            if (img->cursor < length)
                continue;
        }
        if (ready < 0 || !tvt_decode(img, i, img->encoded)) {
            /** A damaged fine level must never discard its last good parent. */
            img->blocked = img->goal = img->level;
            ++p->failures;
        } else {
            img->level = i;
            p->resident += tvt_pixels(img, i);
            ++p->promotions;
            p->dirty = true;
        }
        cancel(p, img);
    }
    return true;
}

int32_t tenon_texture_advance(int64_t id, int32_t kib, int32_t blocks) {
    Atlas* a = get_atlas(id);
    if (!a || a->pending || kib < 1 || kib > 131072 || blocks < 1 || blocks > 256)
        return 0;
    TexPool* p = a->pool;
    if (!p || !p->n)
        return 1;
    uint32_t budget = (uint32_t)kib * 256;
    if (budget > MAX_TEXELS - a->count)
        budget = MAX_TEXELS - a->count;
    if (budget < p->roots)
        return 0;
    p->budget = budget;
    p->rate = (unsigned)blocks;
    p->spent = 0;
    plan(p);
    if (!promote(p))
        return 0;
    p->pending = 0;
    for (unsigned i = 0; i < p->n; ++i) {
        TvtImage* img = p->images[i];
        img->demand = 0;
        p->pending += img->tiles ? tvt_tile_pending(p, img) : img->goal < img->level;
    }
    if (!p->dirty && p->original == a->count)
        return 1;
    return tvt_join(a) ? 2 : 0;
}
