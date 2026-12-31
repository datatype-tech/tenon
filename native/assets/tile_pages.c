#include "tiled.h"
#ifdef TENON_PORTABLE
#include "resources.h"
#endif

/** An independently compressed tile always fits a single external block. */
static int fetch(TvtImage* img, uint32_t index, TvtEntry e, uint8_t* data) {
#ifdef TENON_PORTABLE
    if (img->keys)
        return port_block_read(img->keys + index * 32, data, e.length);
#else
    (void)index;
#endif
    return tvt_read(img, e.offset, data, e.length) ? 1 : -1;
}

bool tvt_tile_load(TexPool* pool, TvtImage* img) {
    TvtTiles* t = img->tiles;
    uint32_t pos = (t->start + t->next++) % t->kept;
    unsigned k = t->order[pos].index;
    TvtPage* page = t->pages + k;
    TvtEntry e = page->entry;
    uint8_t* data = malloc(e.length);
    if (!data)
        return false;
    ++pool->spent;
    int ready = fetch(img, k, e, data);
    if (!ready) {
        /** With a single request per tick even a permanently missing file
         * must not prevent its siblings from becoming resident. */
        t->resume = pos + 1;
        img->waiting = pool->turn;
        free(data);
        return true;
    }
    img->waiting = 0;
    uint32_t* pixels = malloc(page->cells * sizeof(*pixels));
    if (!pixels) {
        free(data);
        return false;
    }
    if (ready > 0)
        pool->read += e.length;
    if (ready < 0 || tvt_check(1, data, e.length) != e.check ||
        !tvt_inflate(data, e.length, pixels, page->cells)) {
        free(pixels);
        page->failed = true;
        ++pool->failures;
    } else {
        page->pixels = pixels;
        pool->resident += page->cells;
        ++pool->promotions;
        pool->dirty = true;
    }
    free(data);
    return true;
}

/** Opt in before the first join. Shared maps use one stable identity and one header
 * per tiled level, even if the map appears in more than one material or slot. */
int32_t tenon_texture_feedback(int64_t id, int32_t material) {
    Atlas* atlas = get_atlas(id);
    TexPool* p = atlas ? atlas->pool : NULL;
    if (!p || p->joined || (unsigned)material >= MAX_MATERIALS)
        return 0;
    bool any = false;
    uint32_t headers = 0;
    TvtImage** maps = p->links[material];
    for (unsigned s = 0; s < MAP_COUNT; ++s) {
        TvtImage* img = maps[s];
        if (!img || !img->tiles)
            continue;
        any = true;
        bool unique = !img->tiles->feedback;
        for (unsigned j = 0; j < s; ++j)
            unique &= maps[j] != img;
        if (unique)
            headers += img->h.root;
    }
    if (!any || headers + p->roots > MAX_TEXELS - atlas->count)
        return 0;
    if (!p->feedback) {
        p->feedback = calloc(1, sizeof(PageFeedback));
        if (!p->feedback)
            return 0;
        p->feedback->owners = 1;
    }
    p->feedback->words = (p->pages + 31) / 32;
    p->headers += headers;
    p->resident += headers;
    p->roots += headers;
    for (unsigned s = 0; s < MAP_COUNT; ++s)
        if (maps[s] && maps[s]->tiles)
            maps[s]->tiles->feedback = true;
    return 1;
}

static uint32_t page_at(const TvtTiles* t, uint32_t i) {
    return t->feedback ? i + 1 + t->pages[i].level : i;
}

/** Each entry resolves to one resident tile (or the dense tail). The high
 * nibble records how often to halve coordinates. Build from coarse to fine
 * so the shader needs just one indirection even if several levels are absent. */
static void publish_table(TvtImage* img, uint32_t* table) {
    TvtTiles* t = img->tiles;
    uint32_t root = img->offset + t->count;
    if (t->feedback) {
        root += img->h.root;
        for (uint32_t l = 0; l < img->h.root; ++l) {
            uint32_t first = img->mips[l].key;
            table[first + l] = t->base + first;
        }
    }
    for (unsigned i = t->count; i-- > 0;) {
        const TvtPage* page = t->pages + i;
        if (page->pixels) {
            table[page_at(t, i)] = page->offset;
            continue;
        }
        TvtMip m = img->mips[page->level], parent = img->mips[page->level + 1];
        uint32_t k = i - m.key, cols = tile_edge(m.width);
        uint32_t x = (k % cols) / 2, y = (k / cols) / 2;
        uint32_t key = parent.key + y * tile_edge(parent.width) + x;
        table[page_at(t, i)] = (1u << 28) + (key < t->count ? table[page_at(t, key)] : root);
    }
}

uint32_t tvt_tile_join(TexPool* pool, TvtImage* img, uint32_t cursor) {
    TvtTiles* t = img->tiles;
    uint32_t prior = img->offset;
    img->offset = cursor;
    uint32_t cells = t->count + (t->feedback ? img->h.root : 0);
    cursor += cells;
    uint32_t old = prior + cells;
    for (unsigned l = img->h.root; l < img->h.levels; ++l) {
        uint32_t cells = tvt_pixels(img, l);
        if (img->published)
            tvt_keep(pool, old, cursor, cells);
        if (!img->published || old != cursor)
            memcpy(pool->joined + cursor, img->mips[l].pixels, cells * 4);
        cursor += cells;
        old += cells;
    }
    for (unsigned i = 0; i < t->count; ++i) {
        TvtPage* page = t->pages + i;
        if (!page->pixels)
            continue;
        if (page->offset)
            tvt_keep(pool, page->offset, cursor, page->cells);
        if (page->offset != cursor)
            memcpy(pool->joined + cursor, page->pixels, page->cells * 4);
        page->offset = cursor;
        cursor += page->cells;
    }
    publish_table(img, pool->joined + img->offset);
    img->published = cursor - img->offset;
    return cursor;
}
