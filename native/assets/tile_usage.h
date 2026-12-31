#ifndef TENON_TILE_USAGE_H
#define TENON_TILE_USAGE_H
#include "tiled.h"
#include <stdio.h>

/** At most eight visible channels per image. The full count discloses bounded omissions. */
enum { TVT_USER_LIMIT = 8 };
typedef struct {
    uint16_t count, keys[TVT_USER_LIMIT];
} TileUsers;

/** Match native and web recordings. Gather only on explicit trace export, with no heap traffic.
 * Sort by requested diameter, then by ascending material and slot for ties.
 */
static void gather_users(const Atlas* a, TileUsers* users) {
    const TexPool* p = a->pool;
    const TvtDemand* demand = p->requested[p->turn & 1u];
    for (unsigned m = 0; m < MAX_MATERIALS; ++m) {
        if (!demand[m].pixels)
            continue;
        for (unsigned slot = 0; slot < MAP_COUNT; ++slot) {
            TvtImage* img = p->links[demand[m].owner[slot]][slot];
            if (!img || !img->tiles)
                continue;
            TileUsers* row = &users[img->tiles->image];
            unsigned at = row->count++;
            if (at > TVT_USER_LIMIT)
                at = TVT_USER_LIMIT;
            while (at && demand[row->keys[at - 1] / MAP_COUNT].pixels < demand[m].pixels) {
                if (at < TVT_USER_LIMIT)
                    row->keys[at] = row->keys[at - 1];
                --at;
            }
            if (at < TVT_USER_LIMIT)
                row->keys[at] = (uint16_t)(m * MAP_COUNT + slot);
        }
    }
}

/** Emit the receiver, slot, authored source and largest requested edge in pixels. */
static size_t encode_users(char* dst, size_t room, const Atlas* a, const TileUsers* row) {
    const TexPool* p = a->pool;
    unsigned count = row->count > TVT_USER_LIMIT ? TVT_USER_LIMIT : row->count;
    int n = snprintf(dst, room, "\",\"extraRequests\":%u,\"requests\":[", row->count - count);
    if (n < 0 || (size_t)n >= room)
        return 0;
    size_t pos = (size_t)n;
    for (unsigned j = 0; j < count; ++j) {
        unsigned m = row->keys[j] / MAP_COUNT, slot = row->keys[j] % MAP_COUNT;
        const TvtDemand* request = &p->requested[p->turn & 1u][m];
        n = snprintf(dst + pos, room - pos, "%s[%u,%u,%u,%u]", j ? "," : "", m, slot,
                     (unsigned)request->owner[slot], (unsigned)request->pixels);
        if (n < 0 || (size_t)n >= room - pos)
            return 0;
        pos += (size_t)n;
    }
    if (room - pos < 3)
        return 0;
    memcpy(dst + pos, "]}", 3);
    return pos + 2;
}
#endif
