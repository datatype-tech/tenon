#include "pages.h"

/** The first slot keeps the legacy single-field ABI. Other tables are lazy,
 * so ordinary games do not pay a fixed 16-table cost in Wasm memory. */
static TerrainPages first;
static TerrainPages* fields[16] = {&first};
TerrainPages* port_field = &first;

TerrainPages* port_get_field(int slot) {
    return (unsigned)slot < 16 ? fields[slot] : NULL;
}

static void release(int i) {
    if (!fields[i])
        return;
    land_reset(&fields[i]->edges);
    free(fields[i]->pages);
    if (i) {
        free(fields[i]);
        fields[i] = NULL;
    } else {
        memset(&first, 0, sizeof first);
    }
}

void port_free_pages(void) {
    for (int i = 0; i < 16; ++i)
        release(i);
    port_field = &first;
}

int32_t tenon_terrain_batch(int64_t frame, int32_t mask) {
    if (frame != 1 || (unsigned)mask > 65535)
        return -1;
    for (int i = 0; i < 16; ++i) {
        if (!(mask & (1 << i)) && fields[i] && (i || fields[i]->pages))
            release(i);
        else if (fields[i]) {
            land_reset(&fields[i]->edges);
            fields[i]->pending = fields[i]->selecting = false;
        }
    }
    port_field = &first;
    return low(PAGE_LIMIT, (MAX_TRIANGLES - port_count()) / 224);
}

int32_t tenon_terrain_select(int64_t frame, int32_t slot) {
    if (frame != 1 || (unsigned)slot >= 16)
        return 0;
    if (!fields[slot])
        fields[slot] = calloc(1, sizeof(TerrainPages));
    if (!fields[slot])
        return 0;
    port_field = fields[slot];
    land.matrices = 0;
    land.pending = land.selecting = false;
    return 1;
}

int64_t tenon_terrain_info(int64_t frame, int32_t slot, int32_t key) {
    if (frame != 1 || (unsigned)key > 10 || (unsigned)slot >= 16)
        return -1;
    const TerrainPages* t = fields[slot];
    if (!t || !t->pages)
        return -1;
    if (key == 9)
        return t->edges.added;
    if (key == 10)
        return t->edges.links;
    if (key == 8)
        return t->token;
    int64_t counts[] = {2LL * t->cells * t->cells,
                        t->requested,
                        t->resident,
                        t->hits,
                        t->misses,
                        t->evictions,
                        t->triangles,
                        t->seams};
    return counts[key];
}

int64_t tenon_terrain_metric(int64_t frame, int32_t key) {
    if (frame != 1 || (unsigned)key >= 8)
        return -1;
    int64_t total = 0;
    for (int i = 0; i < 16; ++i)
        if (fields[i] && fields[i]->pages)
            total += tenon_terrain_info(frame, i, key);
    return total;
}
