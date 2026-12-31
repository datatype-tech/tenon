#ifndef TENON_CPU_RADIANCE_HPP
#define TENON_CPU_RADIANCE_HPP

#include "light.hpp"
#include <array>

namespace tenon::indirect {
struct Index {
    int x, y, z;
    bool operator==(Index b) const {
        return x == b.x && y == b.y && z == b.z;
    }
};
struct Cell {
    Index key{};
    bool ready = false, pending = false;
    /** Cosine-filtered radiance for the six signed axes. */
    V lobes[6]{};
    V evaluate(V n) const {
        return lobes[n.x < 0] * (n.x * n.x) + lobes[2 + (n.y < 0)] * (n.y * n.y) +
               lobes[4 + (n.z < 0)] * (n.z * n.z);
    }
};
struct Cascade {
    static constexpr int width = 9, height = 7, total = width * width * height;
    double spacing = 0;
    Index start{};
    std::array<Cell, total> cells{};
    static constexpr int wrap(int i, int n) {
        return (i % n + n) % n;
    }
    static int slot(Index p) {
        return (wrap(p.z, width) * height + wrap(p.y, height)) * width + wrap(p.x, width);
    }
    V position(Index p) const {
        return V{p.x + 0.5, p.y + 0.5, p.z + 0.5} * spacing;
    }
    double sample(const Lighting& lights, V point, V normal, V& color) const;
};
struct Directions {
    V primary[1024], secondary[1024];
    int count;
    explicit Directions(int samples);
    void fill(const Lighting& lights, V origin, Cell& dst) const;
};
} /** namespace tenon::indirect */

/** Owned by a single Frame. No global caches shared between games or cameras. */
struct Radiance {
    tenon::indirect::Cascade grids[2]{};
    int64_t revision = -1;
    uint32_t anisotropy = 0;
    uint64_t shading = 0;
    uint32_t count = 0;
    Light lamps[MAX_LIGHTS]{};
    Material paints[MAX_MATERIALS]{};
    Mapping maps[MAX_MATERIALS][MAP_COUNT]{};
    uint32_t materials = 0, triangles = 0;
    int cursor = 0, pending = 0, required = 0;
    Dome dome{};
    Vec4 sky[3]{};
    int samples = 0, updated = 0;
    double far_clip = 0, pixel = 0;
    bool refresh(const Frame& f, const tenon::Lighting& light, int directions, int budget);
    bool sample(const tenon::Lighting& light, tenon::V p, tenon::V n, tenon::V& result) const;
};
#endif
