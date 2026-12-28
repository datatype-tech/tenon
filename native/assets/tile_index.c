#include "tiled.h"

void tvt_tile_close(TvtTiles* t) {
    if (!t)
        return;
    if (t->pages) {
        for (unsigned i = 0; i < t->count; ++i)
            free(t->pages[i].pixels);
    }
    free(t->order);
    free(t->pages);
    free(t);
}

static bool validate(TvtImage* img, const TvtEntry* records, uint32_t bytes) {
    const TvtHeader* h = &img->h;
    uint32_t offset = sizeof(*h) + bytes;
    uint32_t k = 0;
    for (unsigned l = 0; l < h->levels; ++l) {
        TvtMip m = img->mips[l];
        for (unsigned y = 0; y < tile_edge(m.height); ++y) {
            for (unsigned x = 0; x < tile_edge(m.width); ++x) {
                uint32_t n = tile_span(m.width, x) * tile_span(m.height, y);
                TvtEntry e = records[k];
                if (e.offset != offset || e.length < 6 || e.length > n * 4 + n / 128 + 64)
                    return false;
                if (l < h->root)
                    img->tiles->pages[k] = (TvtPage){.entry = e, .cells = n, .level = l};
                else
                    img->entries[l] = e;
                offset += e.length;
                ++k;
            }
        }
    }
    return offset == h->length && k * sizeof(TvtEntry) == bytes;
}

bool tvt_tile_index(TvtImage* img) {
    const TvtHeader* h = &img->h;
    uint32_t w = h->width, height = h->height, n = 0;
    for (unsigned l = 0; l < h->levels; ++l) {
        if ((w == 1 && height == 1) != (l + 1 == h->levels))
            return false;
        img->mips[l] = (TvtMip){w, height, n, NULL};
        n += tile_edge(w) * tile_edge(height);
        w = (w + 1) / 2;
        height = (height + 1) / 2;
    }
    uint32_t keys = img->mips[h->root].key;
    uint32_t bytes = n * sizeof(TvtEntry);
    if (keys > TVT_PAGES || bytes > img->size - sizeof(*h))
        return false;
    if (keys) {
        TvtTiles* t = img->tiles = calloc(1, sizeof(*t));
        if (!t)
            return false;
        t->count = keys;
        t->finest = h->root;
        t->pages = calloc(keys, sizeof(TvtPage));
        t->order = malloc(keys * sizeof(TvtRequest));
        if (!t->pages || !t->order)
            return false;
    }
    TvtEntry* records = malloc(bytes);
    if (!records)
        return false;
    bool ok = tvt_read(img, sizeof(*h), records, bytes) &&
              tvt_check(tvt_check(1, (const uint8_t*)h + 4, 24), records, bytes) == h->check &&
              validate(img, records, bytes);
    free(records);
    return ok && tvt_tail(img, bytes, keys);
}
