#include "pages.h"

int32_t tenon_terrain_capacity(int64_t frame) {
    return frame == 1 ? low(PAGE_LIMIT, (MAX_TRIANGLES - port_count()) / 256) : 0;
}

static bool collect(TerrainPages* t, int side) {
    if (!t || !t->pending || t->cursor != t->misses)
        return false;
    LandStrip* strip = &t->edges.strip[side];
    if (strip->count)
        return strip->linked != 0;
    port_use_transform(t->transform);
    for (int j = 0; j < t->requested; ++j) {
        const Page* p = t->active[j];
        Tile tile = p->tile;
        if (!land_outer(side, tile.x, tile.z, tile.size, t->cells))
            continue;
        int start = side % 2 ? tile.x : tile.z;
        for (int i = 0; i < PAGE_SIDE; ++i) {
            Corner local = p->grid[land_offset(side, i)];
            V3 n = port_transform(local).normal;
            int at = (start + i * (tile.size / 8)) * (LAND_UNIT / t->cells);
            LandKnot knot = {.n = {n.x, n.y, n.z}, .at = at};
            /** Do not round two different translations to floats before
             * adding the edge offsets. The result is rounded once at emit. */
            double x = (local.u - .5) * t->extent, z = (local.v - .5) * t->extent;
            for (int k = 0; k < 3; ++k) {
                const double* m = t->transform[0] + k * 4;
                knot.p[k] = x * m[0] + local.position.y * m[1] + z * m[2] + m[3];
            }
            if (!land_push(strip, knot))
                return false;
        }
    }
    return true;
}

int32_t tenon_terrain_link(int64_t frame, int32_t a, int32_t b, int32_t axis) {
    return tenon_terrain_span(frame, a, b, axis, 0, 8, 0, 8);
}

int32_t tenon_terrain_span(int64_t frame, int32_t a, int32_t b, int32_t axis, int32_t a0,
                           int32_t a1, int32_t b0, int32_t b1) {
    if (frame != 1 || a == b || (unsigned)axis > 1)
        return 0;
    TerrainPages *left = port_get_field(a), *right = port_get_field(b);
    int side = axis ? 1 : 2;
    return collect(left, side) && collect(right, side ^ 2) &&
           land_span(&left->edges, a, &right->edges, b, axis, a0, a1, b0, b1);
}

int32_t tenon_terrain_finish(int64_t frame, int32_t slot, int32_t material, int32_t object) {
    TerrainPages* t = port_get_field(slot);
    if (frame != 1 || !t || !t->edges.links || !t->pending)
        return 0;
    port_field = t;
    port_use_transform(t->transform);
    return tenon_terrain_draw(frame, material, object);
}
