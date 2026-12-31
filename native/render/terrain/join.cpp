#include "pages.hpp"

using namespace tenon;
using namespace tenon::terrain;

/** One page has at most 128 interior triangles, 64 extra triangles for
 * boundary fans, 32 internal midpoints and 32 exported samples. Charge
 * each inter-field insertion to the finer page which supplies it. */
int32_t tenon_terrain_capacity(int64_t frame) {
    const auto* f = rt_frame(frame);
    return f ? std::min(2048u, (MAX_TRIANGLES - f->triangles) / 256) : 0;
}

static bool collect(Terrain* field, int side) {
    if (!field || !field->pending || field->cursor != field->missing.size())
        return false;
    auto* strip = &field->edges.strip[side];
    if (strip->count)
        return strip->linked != 0;
    const auto& m = field->matrices;
    for (auto tile : field->cut) {
        if (!land_outer(side, tile.x, tile.z, tile.size, field->resolution))
            continue;
        auto page = field->pages.find(tile);
        if (page == field->pages.end())
            return false;
        const int start = side % 2 ? tile.x : tile.z;
        for (int i = 0; i <= cells; ++i) {
            const auto& sample = page->second.points[land_offset(side, i)];
            V p = m[0].apply(sample.position);
            V n = unit(m[1].apply(sample.normal));
            V q = m[2].apply(sample.position);
            int at = (start + i * (tile.size / cells)) * (LAND_UNIT / field->resolution);
            if (!land_push(strip, {{p.x, p.y, p.z}, {n.x, n.y, n.z}, {q.x, q.y, q.z}, at}))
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
    Frame* f = rt_frame(frame);
    if (!f || unsigned(a) >= 16 || unsigned(b) >= 16 || a == b || unsigned(axis) > 1)
        return 0;
    auto* left = f->fields[a];
    auto* right = f->fields[b];
    int side = axis ? 1 : 2;
    return collect(left, side) && collect(right, side ^ 2) &&
           land_span(&left->edges, a, &right->edges, b, axis, a0, a1, b0, b1);
}

int32_t tenon_terrain_finish(int64_t frame, int32_t slot, int32_t material, int32_t object) {
    Frame* f = rt_frame(frame);
    if (!f || unsigned(slot) >= 16 || !f->fields[slot] || !f->fields[slot]->edges.links)
        return 0;
    f->terrain = f->fields[slot];
    return tenon_terrain_draw(frame, material, object);
}
