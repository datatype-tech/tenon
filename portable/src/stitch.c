#include "pages.h"

/** On a balanced cut a split half-edge always borders a tile exactly half
 * as large. Reuse its odd-numbered samples directly, including their normals. */
static int neighbor(Tile tile, int side, int half) {
    int step = tile.size / 2;
    int x = tile.x + (side == 0 ? -step : side == 2 ? tile.size : step * half);
    int z = tile.z + (side == 3 ? -step : side == 1 ? tile.size : step * half);
    Page* p = port_tile(x, z, step);
    if (!p || p->last != land.tick)
        return -1;
    return p->vertex + (side == 0 ? 8 : side == 3 ? 72 : 0);
}
static int midpoint(int edges[4][2], int side, int k) {
    int base = edges[side][k / 4];
    if (base < 0)
        return -1;
    return base + (2 * (k % 4) + 1) * (side % 2 ? 1 : 9);
}
static Corner shared(const LandKnot* p, float u, float v) {
    return (Corner){vec(p->p[0], p->p[1], p->p[2]), vec(p->n[0], p->n[1], p->n[2]), u, v, 0, 0};
}

static int cell(Page* p, int edges[4][2], int material, uint32_t tag, int x, int z) {
    const int offset = z * 9 + x;
    const int start = p->vertex + offset;
    int mid[] = {x == 0 ? midpoint(edges, 0, z) : -1, z == 7 ? midpoint(edges, 1, x) : -1,
                 x == 7 ? midpoint(edges, 2, z) : -1, z == 0 ? midpoint(edges, 3, x) : -1};
    LandRun runs[4] = {0};
    bool fan = mid[0] >= 0 || mid[1] >= 0 || mid[2] >= 0 || mid[3] >= 0;
    if (land.edges.links && (!x || !z || x == 7 || z == 7)) {
        int quantum = LAND_UNIT / land.cells, step = p->tile.size / 8 * quantum;
        for (int i = 0; i < 4; ++i) {
            runs[i] = land_between(&land.edges, i, p->tile.x * quantum + x * step,
                                   p->tile.z * quantum + z * step, step);
            fan |= runs[i].count > 0;
        }
    }
    if (!fan) {
        port_face(start, start + 9, start + 10);
        port_face(start + 10, start + 1, start);
        return 0;
    }
    const Corner a = p->grid[offset], b = p->grid[offset + 10];
    Corner center = {scale(add(a.position, b.position), .5f),
                     unit(add(a.normal, b.normal)),
                     .5f * (a.u + b.u),
                     .5f * (a.v + b.v),
                     0,
                     0};
    const int c = port_emit(port_transform(center), material, tag);
    int corners[] = {0, 9, 10, 1, 0};
    int count = 0;
    for (int i = 0; i < 4; ++i) {
        int left = start + corners[i], right = start + corners[i + 1];
        for (int j = 0; j < runs[i].count; ++j) {
            const LandKnot* knot = runs[i].start + runs[i].stride * j;
            float at = (float)((double)knot->at / LAND_UNIT);
            Corner v = shared(knot, i % 2 ? at : (i == 2), i % 2 ? (i == 1) : at);
            int next = port_emit(v, material, tag);
            port_face(c, left, next);
            left = next;
        }
        if (mid[i] < 0)
            port_face(c, left, right);
        else {
            port_face(c, left, mid[i]);
            port_face(c, mid[i], right);
            ++count;
        }
    }
    return count;
}
int32_t tenon_terrain_draw(int64_t frame, int32_t material, int32_t object) {
    if (frame != 1 || !land.pending || land.cursor != land.misses || object < 1 ||
        (unsigned)material >= view.materials ||
        !port_reserve(land.requested * 224 + land.edges.added))
        return 0;
    land.pending = false;
    int before = port_count();
    uint32_t tag = port_surface_tag(object);
    for (int i = 0; i < land.requested; i++) {
        Page* p = land.active[i];
        for (int j = 0; j < SAMPLES; j++) {
            Corner v = port_transform(p->grid[j]);
            if (land.edges.links) {
                int quantum = LAND_UNIT / land.cells, step = p->tile.size / 8 * quantum;
                const LandKnot* q = land_lookup(&land.edges, p->tile.x * quantum + j % 9 * step,
                                                p->tile.z * quantum + j / 9 * step);
                if (q)
                    v = shared(q, v.u, v.v);
            }
            int k = port_emit(v, material, tag);
            if (!j)
                p->vertex = k;
        }
    }
    int seams = 0;
    for (int i = 0; i < land.requested; i++) {
        Page* p = land.active[i];
        int edges[4][2];
        for (int k = 0; k < 4; k++)
            for (int h = 0; h < 2; h++)
                edges[k][h] = neighbor(p->tile, k, h);
        for (int z = 0; z < 8; z++)
            for (int x = 0; x < 8; x++)
                seams += cell(p, edges, material, tag, x, z);
    }
    land.triangles = port_count() - before;
    bool ok = seams == land.seams;
    land.seams += land.edges.added;
    return ok;
}
