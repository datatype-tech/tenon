#include "pages.hpp"
#include <queue>

using namespace tenon;
using namespace tenon::terrain;

namespace {
struct Candidate {
    Tile tile;
    double priority;
    bool operator<(const Candidate& b) const {
        return priority == b.priority ? tile < b.tile : priority < b.priority;
    }
};

/** A tile receives a screen-space priority based on its cell width and the
 * distance to the nearest point of its conservative bounding sphere. */
struct Selection {
    const Terrain& field;
    const Detail& view;
    const Matrix& world;
    const double target;
    double scale, focal;
    std::priority_queue<Candidate> queue;

    Selection(const Terrain& t, const Detail& d, double pixels)
        : field(t), view(d), world(t.matrices[0]), target(6.0 * pixels) {
        const V up = xyz(view.camera.up);
        focal = 0.5 * view.height / std::sqrt(dot(up, up));
        double squared = 0;
        for (V r : world.rows)
            squared += dot(r, r);
        scale = std::sqrt(squared);
    }

    void add(Cut& cut, Tile node) {
        cut.insert(node);
        if (node.size == cells)
            return;
        const Camera& c = view.camera;
        double w = field.spacing * node.size, h = field.high - field.low;
        V center{(node.x + 0.5 * node.size) * field.spacing - field.extent * 0.5,
                 0.5 * (field.low + field.high),
                 (node.z + 0.5 * node.size) * field.spacing - field.extent * 0.5};
        V rel = world.apply(center) - xyz(c.origin);
        double radius = 0.5 * scale * std::sqrt(w * w * 2 + h * h);
        double z = dot(rel, xyz(c.forward));
        if (z + radius < c.lens.z || z - radius > c.lens.w)
            return;
        for (V axis : {xyz(c.right), xyz(c.up)}) {
            double len = std::sqrt(dot(axis, axis));
            double distance = std::abs(dot(rel, axis)) / len;
            double edge = c.origin.w ? len + radius : z * len + radius * std::sqrt(1 + len * len);
            if (distance > edge)
                return;
        }
        /** The vertical bounds can be tall. Avoid spending every page on the
         * first tile whose bounds touch the eye when the camera is in a valley. */
        double depth =
            c.origin.w ? 1
                       : std::max({double(c.lens.z), z - radius, std::sqrt(dot(rel, rel)) * 0.42});
        double priority = w * scale * focal / (cells * target * depth);
        if (priority > 1)
            queue.push({node, priority});
    }
};

/** A split is atomic with respect to the page budget. Include any coarser
 * neighbours which must also split to keep each shared edge at most 2:1. */
void balance(const Cut& cut, Tile t, Cut& split) {
    if (!split.insert(t).second)
        return;
    const int span = t.size * 2;
    for (auto [x, z] :
         {std::pair{t.x - 1, t.z}, {t.x + t.size, t.z}, {t.x, t.z - 1}, {t.x, t.z + t.size}}) {
        if (x < 0 || z < 0)
            continue;
        const Tile coarse{x / span * span, z / span * span, span};
        if (cut.count(coarse))
            balance(cut, coarse, split);
    }
}
} /** namespace */

void Terrain::choose(const Detail& view, double error) {
    cut.clear();
    Selection pick(*this, view, error);
    pick.add(cut, {0, 0, resolution});
    while (!pick.queue.empty() && cut.size() + 3 <= unsigned(limit)) {
        const Tile t = pick.queue.top().tile;
        pick.queue.pop();
        if (!cut.count(t))
            continue;
        Cut split;
        balance(cut, t, split);
        if (cut.size() + 3 * split.size() > unsigned(limit))
            continue;
        for (Tile parent : split) {
            cut.erase(parent);
            const int half = parent.size / 2;
            for (int z : {0, half})
                for (int x : {0, half})
                    pick.add(cut, {parent.x + x, parent.z + z, half});
        }
    }
}
