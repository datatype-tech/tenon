#include "pages.h"
#include "mesh.h"

static int64_t serial;

int32_t tenon_terrain_matrix(int64_t frame, int32_t slot, double xx, double xy, double xz,
                             double ox, double yx, double yy, double yz, double oy, double zx,
                             double zy, double zz, double oz) {
    if (frame != 1 || (unsigned)slot > 2)
        return 0;
    const double m[] = {xx, xy, xz, ox, yx, yy, yz, oy, zx, zy, zz, oz};
    for (int i = 0; i < 12; i++)
        if (!(fabs(m[i]) <= 1e9))
            return 0;
    land.pending = land.selecting = false;
    land.matrices |= 1 << slot;
    return tenon_mesh_matrix(frame, slot, xx, xy, xz, ox, yx, yy, yz, oy, zx, zy, zz, oz);
}
int64_t tenon_terrain_plan(int64_t frame, int64_t token, int32_t cells, int32_t pages,
                           double extent, double bottom, double top, double error) {
    if (frame != 1 || land.matrices != 7 || cells < 8 || cells > 1048576 || (cells & (cells - 1)) ||
        pages < 1 || pages > PAGE_LIMIT ||
        !(extent >= .001 && extent <= 1e6 && bottom >= -1e6 && top <= 1e6 && bottom <= top &&
          error > 0 && error <= 64))
        return 0;
    land.matrices = 0;
    int limit = low(pages, (MAX_TRIANGLES - port_count()) / 224);
    if (limit < 1)
        return 0;
    if (!token || token != serial || !land.pages || cells != land.cells || extent != land.extent ||
        bottom != land.low || top != land.high || limit != land.limit) {
        if (serial == INT64_MAX)
            return 0;
        port_free_pages();
        land.pages = calloc(limit, sizeof(Page));
        if (!land.pages)
            return 0;
        land.cells = cells;
        land.extent = extent;
        land.low = bottom;
        land.high = top;
        land.limit = limit;
        ++serial;
    }
    land.requested = land.triangles = 0;
    land.selecting = true;
    return serial;
}
int32_t tenon_terrain_limit(int64_t frame) {
    return frame == 1 && land.selecting ? land.limit : 0;
}
int32_t tenon_terrain_request(int64_t frame, int32_t x, int32_t z, int32_t size) {
    if (frame != 1 || !land.selecting || size < 8 || size > land.cells || (size & (size - 1)) ||
        x < 0 || z < 0 || x > land.cells - size || z > land.cells - size || x % size || z % size ||
        land.requested >= land.limit)
        return 0;
    land.tiles[land.requested++] = (Tile){x, z, size};
    return 1;
}
int32_t tenon_terrain_load(int64_t frame, int32_t seams) {
    if (frame != 1 || !land.selecting || !land.requested || seams < 0 ||
        seams > land.requested * 32)
        return 0;
    land.selecting = false;
    land.seams = seams;
    land.pending = port_load_pages();
    return land.pending;
}
int32_t tenon_terrain_tile(int64_t frame, int32_t index, int32_t field) {
    if (frame != 1 || !land.pending || (unsigned)index >= land.misses || (unsigned)field >= 3)
        return -1;
    Tile t = land.missing[index]->tile;
    return field == 0 ? t.x : field == 1 ? t.z : t.size / 8;
}
int32_t tenon_terrain_vertex(int64_t frame, double height, double nx, double ny, double nz) {
    if (frame != 1 || !land.pending || land.cursor >= land.misses ||
        !(height >= land.low && height <= land.high))
        return 0;
    V3 n = unit(vec(nx, ny, nz));
    if (!(dot(n, n) > .99f))
        return 0;
    Page* p = land.missing[land.cursor];
    const int i = p->filled;
    const double u = (p->tile.x + i % 9 * (p->tile.size / 8)) / (double)land.cells;
    const double v = (p->tile.z + i / 9 * (p->tile.size / 8)) / (double)land.cells;
    p->grid[i] =
        (Corner){vec((u - .5) * land.extent, height, (v - .5) * land.extent), n, u, v, 0, 0};
    if (++p->filled == SAMPLES)
        land.cursor++;
    return 1;
}
double tenon_terrain_read(int64_t frame, int32_t index, int32_t field) {
    if (frame != 1 || !land.pending || land.cursor != land.misses || (unsigned)field >= 6 ||
        (unsigned)index >= land.requested * SAMPLES)
        return NAN;
    Corner c = land.active[index / SAMPLES]->grid[index % SAMPLES];
    V3 v = field < 3 ? c.position : c.normal;
    return field % 3 == 0 ? v.x : field % 3 == 1 ? v.y : v.z;
}
int64_t tenon_terrain_metric(int64_t frame, int32_t field) {
    if (frame != 1 || !land.pages || (unsigned)field >= 8)
        return -1;
    int64_t stats[] = {2LL * land.cells * land.cells,
                       land.requested,
                       land.resident,
                       land.hits,
                       land.misses,
                       land.evictions,
                       land.triangles,
                       land.seams};
    return stats[field];
}
