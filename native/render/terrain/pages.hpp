#ifndef TENON_PAGES_HPP
#define TENON_PAGES_HPP
#include "../clusters/indexed.hpp"
#include "../../terrain.h"
#include "../../assets/land_edges.h"
#include <array>
#include <set>
#include <tuple>

namespace tenon::terrain {
constexpr int cells = 8, stride = cells + 1, samples = stride * stride;
struct Tile {
    int x, z, size;
    bool operator<(const Tile& b) const {
        return std::tie(size, z, x) < std::tie(b.size, b.z, b.x);
    }
};

struct VertexSample {
    V position, normal;
};
struct Page {
    std::array<VertexSample, samples> points;
    uint64_t last = 0;
    unsigned filled = 0;
};
using Cut = std::set<Tile>;
struct Request {
    Tile tile;
    Page* page;
};
} /** namespace tenon::terrain */

struct Terrain {
    using Tile = tenon::terrain::Tile;
    using Page = tenon::terrain::Page;
    Matrix matrices[3];
    LandEdges edges{};
    ~Terrain() {
        land_reset(&edges);
    }
    unsigned transforms = 0;
    int resolution = 0, limit = 0;
    double extent = 0, low = 0, high = 0;
    double spacing = 0;
    int64_t token = 0;
    uint64_t tick = 0;
    std::map<Tile, Page> pages;
    tenon::terrain::Cut cut;
    std::vector<tenon::terrain::Request> missing;
    size_t cursor = 0;
    unsigned hits = 0, evicted = 0, count = 0, seams = 0;
    bool pending = false;
    bool selecting = false;
    uint32_t before = 0;
    std::vector<Tile> requested;
    std::vector<const Page*> pinned;

    void choose(const Detail& view, double error);
    void load();
    bool emit(int64_t frame, int material, int object);
};
#endif
