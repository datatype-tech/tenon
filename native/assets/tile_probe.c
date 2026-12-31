#include "tile_probe.h"
#include "tile_usage.h"
#include <stdio.h>

/** One run per contiguous state in the virtual address space, starting at
 * mip zero in row-major order. Never disclose the developer's source paths. */
static char state(const TvtPage* page) {
    if (page->failed)
        return 'f';
    if (page->pixels)
        return 'r';
    if (page->selected)
        return 'w';
    return page->wanted ? 'l' : 'x';
}

static size_t encode_map(char* dst, size_t room, const Atlas* atlas, const TileUsers* users,
                         const TvtImage* img, unsigned index, bool comma) {
    const TvtTiles* t = img->tiles;
    int n =
        snprintf(dst, room,
                 "%s{\"id\":%u,\"material\":%u,\"slot\":%u,\"width\":%u,\"height\":%u,\"runs\":\"",
                 comma ? "," : "", index, t->material, t->slot, img->h.width, img->h.height);
    if (n < 0 || (size_t)n >= room)
        return 0;
    size_t pos = (size_t)n;
    for (unsigned i = 0; i < t->count;) {
        char mark = state(t->pages + i);
        unsigned start = i++;
        while (i < t->count && state(t->pages + i) == mark)
            ++i;
        n = snprintf(dst + pos, room - pos, "%u%c", i - start, mark);
        if (n < 0 || (size_t)n >= room - pos)
            return 0;
        pos += (size_t)n;
    }
    size_t used = encode_users(dst + pos, room - pos, atlas, users);
    return used ? pos + used : 0;
}

bool tvt_probe(int64_t id, char out[TVT_PROBE_BYTES]) {
    Atlas* atlas = get_atlas(id);
    const TexPool* pool = atlas ? atlas->pool : NULL;
    if (!pool || !pool->pages)
        return false;
    const char start[] = "{\"maps\":[";
    memcpy(out, start, sizeof(start));
    size_t pos = sizeof(start) - 1;
    unsigned omitted = 0, visible = 0;
    TileUsers users[MAX_MATERIALS * MAP_COUNT];
    memset(users, 0, pool->n * sizeof(TileUsers));
    gather_users(atlas, users);
    /** Keep complete maps only. Pathological layouts must not cause an
     * unbounded trace or silently paint truncated rows as missing pages. */
    for (unsigned i = 0; i < pool->n; ++i) {
        const TvtImage* img = pool->images[i];
        if (!img->tiles)
            continue;
        size_t room = TVT_PROBE_BYTES - 32 - pos;
        size_t bytes =
            room < 64 ? 0 : encode_map(out + pos, room, atlas, users + i, img, i, visible > 0);
        if (!bytes) {
            ++omitted;
            continue;
        }
        ++visible;
        pos += bytes;
    }
    int n = snprintf(out + pos, TVT_PROBE_BYTES - pos, "],\"omitted\":%u}", omitted);
    return n > 0 && (size_t)n < TVT_PROBE_BYTES - pos;
}
