#include "pages.h"

void port_reset_field(void) {
    land_reset(&land.edges);
    free(land.pages);
    memset(&land, 0, sizeof(land));
}

static int slot(Tile tile) {
    unsigned h = (unsigned)tile.x * 73856093u ^ (unsigned)tile.z * 19349663u ^
                 (unsigned)tile.size * 83492791u;
    h = (h ^ (h >> 15)) & (SLOTS - 1);
    while (land.lookup[h]) {
        Tile key = land.pages[land.lookup[h] - 1].tile;
        if (key.x == tile.x && key.z == tile.z && key.size == tile.size)
            break;
        h = (h + 1) & (SLOTS - 1);
    }
    return (int)h;
}
Page* port_tile(int x, int z, int size) {
    if (x < 0 || z < 0 || x >= land.cells || z >= land.cells)
        return NULL;
    int i = land.lookup[slot((Tile){x, z, size})];
    return i ? land.pages + i - 1 : NULL;
}
static void rebuild(void) {
    memset(land.lookup, 0, sizeof(land.lookup));
    for (int i = 0; i < land.resident; i++)
        land.lookup[slot(land.pages[i].tile)] = i + 1;
}
static int newest_first(const void* a, const void* b) {
    const Page* p = *(Page* const*)a;
    const Page* q = *(Page* const*)b;
    if (p->last != q->last)
        return p->last > q->last ? -1 : 1;
    return p < q ? -1 : p > q;
}

/** Pin the complete cut before choosing any eviction victim. The hash table
 * is rebuilt after replacements so removed keys never break a probe chain. */
bool port_load_pages(void) {
    land.tick++;
    land.evictions = land.misses = land.cursor = land.hits = 0;
    for (int i = 0; i < land.requested; i++) {
        Tile tile = land.tiles[i];
        Page* p = port_tile(tile.x, tile.z, tile.size);
        if (p) {
            if (p->last == land.tick)
                return false;
            p->last = land.tick;
            if (p->filled == SAMPLES)
                land.hits++;
        }
        land.active[i] = p;
    }
    int unused = 0;
    for (int i = 0; i < land.resident; i++) {
        Page* p = land.pages + i;
        if (p->last != land.tick)
            land.unused[unused++] = p;
    }
    if (land.requested - land.hits > land.limit - land.resident && unused > 1)
        qsort(land.unused, unused, sizeof(Page*), newest_first);
    for (int i = 0; i < land.requested; i++) {
        Page* p = land.active[i];
        if (!p) {
            if (land.resident < land.limit)
                p = land.pages + land.resident++;
            else {
                if (!unused)
                    return false;
                p = land.unused[--unused];
                land.evictions++;
            }
            p->tile = land.tiles[i];
            p->last = land.tick;
            p->filled = 0;
            land.active[i] = p;
        }
        if (p->filled != SAMPLES) {
            p->filled = 0;
            land.missing[land.misses++] = p;
        }
    }
    if (land.misses)
        rebuild();
    return true;
}
