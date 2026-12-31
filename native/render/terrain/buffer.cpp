#include "pages.hpp"

using namespace tenon::terrain;

static Terrain* field(int64_t frame) {
    const auto* f = rt_frame(frame);
    return f ? f->terrain : nullptr;
}

int32_t tenon_terrain_limit(int64_t frame) {
    Terrain* t = field(frame);
    return t && t->selecting ? t->limit : 0;
}

int32_t tenon_terrain_request(int64_t frame, int32_t x, int32_t z, int32_t size) {
    Terrain* t = field(frame);
    if (!t || !t->selecting || size < cells || size > t->resolution || size & (size - 1) || x < 0 ||
        z < 0 || x > t->resolution - size || z > t->resolution - size || x % size || z % size ||
        t->cut.size() >= unsigned(t->limit))
        return 0;
    try {
        Tile tile{x, z, size};
        if (!t->cut.insert(tile).second)
            return 0;
        t->requested.push_back(tile);
        return 1;
    } catch (...) {
        t->selecting = false;
        return 0;
    }
}

int32_t tenon_terrain_load(int64_t frame, int32_t seams) {
    Terrain* t = field(frame);
    if (!t || !t->selecting || t->requested.empty() || unsigned(seams) > t->requested.size() * 32)
        return 0;
    t->selecting = false;
    try {
        t->load();
        /** LRU eviction finishes before any page addresses are exposed to Bid. */
        for (Tile tile : t->requested)
            t->pinned.push_back(&t->pages.at(tile));
        t->seams = seams;
        t->pending = true;
        return 1;
    } catch (...) {
        return 0;
    }
}

double tenon_terrain_read(int64_t frame, int32_t index, int32_t channel) {
    Terrain* t = field(frame);
    if (!t || !t->pending || t->cursor != t->missing.size() ||
        unsigned(index) >= samples * t->pinned.size() || unsigned(channel) >= 6)
        return NAN;
    const auto& point = t->pinned[index / samples]->points[index % samples];
    auto v = channel < 3 ? point.position : point.normal;
    return channel % 3 == 0 ? v.x : channel % 3 == 1 ? v.y : v.z;
}
