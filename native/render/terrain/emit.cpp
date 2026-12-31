#include "pages.hpp"
#include "../../render.h"

using namespace tenon;
using namespace tenon::terrain;

namespace {
struct DrawVertex {
    V p, n, previous;
    double u, v;
};

static DrawVertex shared(const LandKnot& p, double u, double v) {
    return {{p.p[0], p.p[1], p.p[2]},
            {p.n[0], p.n[1], p.n[2]},
            {p.previous[0], p.previous[1], p.previous[2]},
            u,
            v};
}

struct Batch {
    const Terrain& field;
    const int64_t id;
    const int material, object;
    DrawVertex transform(VertexSample v) const {
        const Matrix* m = field.matrices;
        return {m[0].apply(v.position), unit(m[1].apply(v.normal)), m[2].apply(v.position),
                v.position.x / field.extent + 0.5, v.position.z / field.extent + 0.5};
    }

    bool triangle(const DrawVertex& a, const DrawVertex& b, const DrawVertex& c) const {
        int status =
            tenon_rt_triangle(id, material, object, a.p.x, a.p.y, a.p.z, b.p.x, b.p.y, b.p.z, c.p.x,
                              c.p.y, c.p.z, a.n.x, a.n.y, a.n.z, b.n.x, b.n.y, b.n.z, c.n.x, c.n.y,
                              c.n.z, a.previous.x, a.previous.y, a.previous.z, b.previous.x,
                              b.previous.y, b.previous.z, c.previous.x, c.previous.y, c.previous.z);
        return status == 2 ||
               (status == 1 && tenon_rt_coordinates(id, a.u, a.v, 0, b.u, b.v, 0, c.u, c.v, 0));
    }

    /** Take the exact midpoint from the neighbouring fine tile. Using the
     * same sample, normal and UV on both sides prevents cracks or dark seams. */
    const VertexSample* edge(Tile t, int side, int i) const {
        if (t.size == cells)
            return nullptr;
        const int half = t.size / 2;
        int along = i / (cells / 2) * half;
        const int x = side == 0 ? -half : side == 2 ? t.size : along;
        const int z = side == 3 ? -half : side == 1 ? t.size : along;
        Tile neighbour{t.x + x, t.z + z, half};
        if (!field.cut.count(neighbour))
            return nullptr;
        int j = (i * 2 + 1) % cells;
        int col = side == 0 ? cells : side == 2 ? 0 : j;
        int row = side == 3 ? cells : side == 1 ? 0 : j;
        return &field.pages.at(neighbour).points[row * stride + col];
    }
};
} /** namespace */

bool Terrain::emit(int64_t frame, int material, int object) {
    const auto before = rt_frame(frame)->triangles;
    Batch batch{*this, frame, material, object};
    seams = edges.added;
    const int quantum = LAND_UNIT / resolution;
    for (Tile tile : cut) {
        const auto& src = pages.at(tile).points;
        DrawVertex v[samples];
        const int step = tile.size / cells * quantum;
        const int x0 = tile.x * quantum, z0 = tile.z * quantum;
        bool boundary = edges.links && (!tile.x || !tile.z || tile.x + tile.size == resolution ||
                                        tile.z + tile.size == resolution);
        for (int i = 0; i < samples; ++i) {
            v[i] = batch.transform(src[i]);
            if (boundary) {
                auto* p = land_lookup(&edges, x0 + i % stride * step, z0 + i / stride * step);
                if (p)
                    v[i] = shared(*p, v[i].u, v[i].v);
            }
        }
        for (int z = 0; z < cells; ++z)
            for (int x = 0; x < cells; ++x) {
                const int a = z * stride + x, c = a + stride + 1;
                const VertexSample* mid[4] = {x == 0 ? batch.edge(tile, 0, z) : nullptr,
                                              z == cells - 1 ? batch.edge(tile, 1, x) : nullptr,
                                              x == cells - 1 ? batch.edge(tile, 2, z) : nullptr,
                                              z == 0 ? batch.edge(tile, 3, x) : nullptr};
                LandRun runs[4]{};
                bool fan = mid[0] || mid[1] || mid[2] || mid[3];
                if (boundary)
                    for (int side = 0; side < 4; ++side) {
                        runs[side] = land_between(&edges, side, x0 + x * step, z0 + z * step, step);
                        fan |= runs[side].count > 0;
                    }
                if (!fan) {
                    if (!batch.triangle(v[a], v[a + stride], v[c]) ||
                        !batch.triangle(v[c], v[a + 1], v[a]))
                        return false;
                    continue;
                }
                const int corners[] = {a, a + stride, c, a + 1, a};
                DrawVertex center = batch.transform({(src[a].position + src[c].position) * 0.5,
                                                     unit(src[a].normal + src[c].normal)});
                for (int side = 0; side < 4; ++side) {
                    auto& from = v[corners[side]];
                    auto& to = v[corners[side + 1]];
                    auto run = runs[side];
                    if (run.count) {
                        DrawVertex prev = from;
                        for (int k = 0; k < run.count; ++k) {
                            const auto& p = run.start[k * run.stride];
                            double at = double(p.at) / LAND_UNIT;
                            auto next = shared(p, side % 2 ? at : double(side == 2),
                                               side % 2 ? double(side == 1) : at);
                            if (!batch.triangle(center, prev, next))
                                return false;
                            prev = next;
                        }
                        if (!batch.triangle(center, prev, to))
                            return false;
                    } else if (!mid[side]) {
                        if (!batch.triangle(center, from, to))
                            return false;
                    } else {
                        ++seams;
                        DrawVertex split = batch.transform(*mid[side]);
                        if (!batch.triangle(center, from, split) ||
                            !batch.triangle(center, split, to))
                            return false;
                    }
                }
            }
    }
    count = rt_frame(frame)->triangles - before;
    return count != 0;
}
