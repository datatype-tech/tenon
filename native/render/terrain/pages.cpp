#include "pages.hpp"
#include <limits>
using namespace tenon;
using namespace tenon::terrain;

void Terrain::load() {
    // Protect every tile in the current cut before evicting obsolete pages.
    // Otherwise two overlapping views could thrash each other's working set.
    ++tick;
    missing.clear();
    hits = evicted = count = seams = cursor = 0;
    std::vector<std::pair<uint64_t, Tile>> unused;
    for (auto& [key, page] : pages) {
        if (!cut.count(key)) unused.emplace_back(page.last, key);
        else if (page.filled == samples) ++hits;
    }
    std::sort(unused.begin(), unused.end());
    for (auto& [unused_since, key] : unused) {
        if (pages.size() + cut.size() - hits <= unsigned(limit)) break;
        pages.erase(key);
        ++evicted;
    }
    for (Tile tile : cut) {
        auto& page = pages[tile];
        if (page.filled != samples) {
            page.filled = 0;
            missing.push_back({tile, &page});
        }
        page.last = tick;
    }
}

static Terrain* field(int64_t frame) {
    auto* f = rt_frame(frame);
    return f ? f->terrain : nullptr;
}

extern "C" void terrain_destroy(Terrain* terrain) { delete terrain; }

int32_t tenon_terrain_matrix(int64_t frame, int32_t slot, double xx, double xy, double xz, double ox,
                             double yx, double yy, double yz, double oy, double zx, double zy,
                             double zz, double oz) {
    Frame* f = rt_frame(frame);
    if (!f || unsigned(slot) >= 3) return 0;
    if (!f->terrain) f->terrain = new (std::nothrow) Terrain();
    if (!f->terrain) return 0;
    auto& t = *f->terrain;
    for (double v : {xx, xy, xz, ox, yx, yy, yz, oy, zx, zy, zz, oz})
        if (!(std::abs(v) <= 1e9)) return 0;
    t.pending = false;
    t.selecting = false;
    t.matrices[slot] = {{{xx, xy, xz}, {yx, yy, yz}, {zx, zy, zz}}, {ox, oy, oz}};
    t.transforms |= 1u << slot;
    return 1;
}

int64_t tenon_terrain_plan(int64_t frame, int64_t token, int32_t resolution, int32_t budget,
                           double extent, double low, double high, double pixels) {
    Frame* f = rt_frame(frame);
    if (!f || !f->terrain || f->terrain->transforms != 7 || !f->detail.height ||
        resolution < 8 || resolution > 1048576 || (resolution & (resolution - 1)) ||
        budget < 1 || budget > 2048 || !(extent >= 0.001 && extent <= 1e6 &&
        low <= high && low >= -1e6 && high <= 1e6 && pixels > 0 && pixels <= 64)) return 0;
    auto& t = *f->terrain;
    t.transforms = 0;
    if (!token || token != t.token || t.resolution != resolution || t.extent != extent ||
        t.low != low || t.high != high) {
        if (t.token == INT64_MAX) return 0;
        ++t.token;
        t.pages.clear();
        t.resolution = resolution;
        t.extent = extent;
        t.low = low;
        t.high = high;
        t.spacing = extent / resolution;
    }
    // 128 interior triangles plus at most three extra per boundary cell.
    t.limit = std::min(unsigned(budget), (MAX_TRIANGLES - f->triangles) / 224);
    if (!t.limit) return 0;
    t.before = f->triangles;
#ifndef TENON_NATIVE_PREVIEW
    t.requested.clear();
    t.pinned.clear();
    t.cut.clear();
    t.selecting = true;
    return t.token;
#else
    try {
        t.choose(f->detail, pixels);
        t.load();
        t.pending = true;
        return t.token;
    } catch (...) {
        return 0;
    }
#endif
}

int32_t tenon_terrain_tile(int64_t frame, int32_t index, int32_t field_id) {
    Terrain* t = field(frame);
    if (!t || !t->pending || unsigned(index) >= t->missing.size() || unsigned(field_id) >= 3)
        return -1;
    Tile tile = t->missing[index].tile;
    return field_id == 0 ? tile.x : field_id == 1 ? tile.z : tile.size / cells;
}

int32_t tenon_terrain_vertex(int64_t frame, double height, double nx, double ny, double nz) {
    Terrain* t = field(frame);
    if (!t || !t->pending || t->cursor >= t->missing.size() ||
        !(height >= t->low && height <= t->high)) return 0;
    const auto& request = t->missing[t->cursor];
    Tile tile = request.tile;
    Page& page = *request.page;
    V n = unit({nx, ny, nz});
    if (!(dot(n, n) > 0.99)) return 0;
    const double step = tile.size / cells;
    double x = (tile.x + page.filled % stride * step) * t->spacing - t->extent * 0.5;
    double z = (tile.z + page.filled / stride * step) * t->spacing - t->extent * 0.5;
    page.points[page.filled] = {{x, height, z}, n};
    if (++page.filled == samples) ++t->cursor;
    return 1;
}

int32_t tenon_terrain_draw(int64_t frame, int32_t material, int32_t object) {
    Terrain* t = field(frame);
    if (!t || !t->pending || t->cursor != t->missing.size()) return 0;
    t->pending = false;
    try {
#ifdef TENON_NATIVE_PREVIEW
        if (!t->emit(frame, material, object)) return 0;
#else
        Frame* f = rt_frame(frame);
        if (f->triangles <= t->before || unsigned(material) >= f->material_count || object < 1)
            return 0;
        t->count = f->triangles - t->before;
#endif
        rt_frame(frame)->detail.terrain = true;
        return 1;
    } catch (...) {
        return 0;
    }
}

int64_t tenon_terrain_metric(int64_t frame, int32_t key) {
    Terrain* t = field(frame);
    if (!t || unsigned(key) >= 8) return -1;
    int64_t stats[] = {2LL * t->resolution * t->resolution, int64_t(t->cut.size()),
        int64_t(t->pages.size()), t->hits, int64_t(t->missing.size()), t->evicted, t->count, t->seams};
    return stats[key];
}
