#include "indexed.hpp"
#include <unordered_map>

namespace tenon {
namespace {
/** A directed link stores the two opposite corners incident on one edge. */
struct Edge {
    unsigned to, uses;
};
struct Ring {
    std::vector<Edge> neighbors;
    std::vector<std::pair<unsigned, unsigned>> wedges;
    unsigned destination;
    bool locked = false;
    bool used = false;
    void add(unsigned v) {
        for (Edge& e : neighbors) {
            if (e.to == v) {
                ++e.uses;
                return;
            }
        }
        neighbors.push_back({v, 1});
    }
    bool adjacent(unsigned index) const {
        for (auto e : neighbors)
            if (e.to == index)
                return true;
        return false;
    }
};
struct Collapse {
    unsigned from, to;
    double loss;
};

double uv(const ModelVertex& a, const ModelVertex& b, const ModelVertex& c) {
    return (b.u - a.u) * (c.v - a.v) - (b.v - a.v) * (c.u - a.u);
}

/** Collapse to an existing vertex so adjacent pieces agree exactly on their
 * shared edge positions and attributes. Never relocate an open boundary. */
double loss(const ModelVertex* p, const Ring& ring, unsigned from, unsigned to) {
    const auto &a = p[from], &b = p[to];
    V d = b.position - a.position;
    double penalty = dot(d, d) * 0.0016;
    double bend = 1 - std::clamp(dot(unit(a.normal), unit(b.normal)), 0.0, 1.0);
    penalty += dot(d, d) * 0.15 * bend;
    double error = 0;
    for (auto [u, v] : ring.wedges) {
        V edge = p[v].position - p[u].position;
        V old = cross(edge, a.position - p[u].position);
        double original = dot(old, old);
        if (original < 1e-22)
            return -1;
        double offset = dot(d, old);
        error = std::max(error, offset * offset / original);
        if (u == to || v == to)
            continue;
        V next = cross(edge, b.position - p[u].position);
        double size = dot(next, next), agreement = dot(old, next);
        if (size < original * 0.0025 || agreement <= 0 ||
            agreement * agreement < 0.36 * original * size)
            return -1;
        double area = uv(a, p[u], p[v]);
        if (std::abs(area) > 1e-12 && uv(b, p[u], p[v]) * area <= 0)
            return -1;
        auto secondary = [&](const ModelVertex& x) {
            return (p[u].u1 - x.u1) * (p[v].v1 - x.v1) - (p[u].v1 - x.v1) * (p[v].u1 - x.u1);
        };
        if (std::abs(secondary(a)) > 1e-12 && secondary(a) * secondary(b) <= 0)
            return -1;
    }
    return std::sqrt(error + penalty);
}

unsigned reduce(const ModelVertex* p, std::vector<Face>& faces, unsigned goal, double& bound) {
    std::unordered_map<unsigned, Ring> links;
    links.reserve(faces.size());
    auto wedge = [&](unsigned i, unsigned j, unsigned k) {
        Ring& ring = links[i];
        ring.destination = i;
        ring.add(j);
        ring.add(k);
        ring.wedges.emplace_back(j, k);
    };
    for (Face f : faces) {
        wedge(f.a, f.b, f.c);
        wedge(f.b, f.c, f.a);
        wedge(f.c, f.a, f.b);
    }
    std::vector<Collapse> queue;
    queue.reserve(links.size());
    for (auto& [i, ring] : links) {
        for (auto e : ring.neighbors)
            if (e.uses != 2)
                ring.locked = true;
        if (ring.locked || ring.neighbors.size() < 4 || ring.neighbors.size() > 32)
            continue;
        Collapse best{i, i, 1e30};
        for (Edge edge : ring.neighbors) {
            const auto& other = links.at(edge.to);
            if (other.neighbors.size() > 32)
                continue;
            /** Link condition: the two removed triangles are the only
             * common neighbors. A third would leave overlapping surfaces. */
            unsigned common = 0;
            for (auto n : ring.neighbors)
                common += other.adjacent(n.to);
            if (common != 2)
                continue;
            double cost = loss(p, ring, i, edge.to);
            if (cost >= 0 && cost < best.loss)
                best = {i, edge.to, cost};
        }
        if (best.from != best.to)
            queue.push_back(best);
    }
    std::sort(queue.begin(), queue.end(), [](Collapse a, Collapse b) {
        return a.loss == b.loss ? a.from < b.from : a.loss < b.loss;
    });
    double maximum = 0;
    unsigned count = 0;
    for (const auto& candidate : queue) {
        if (faces.size() <= goal + 2 * count)
            break;
        Ring& ring = links.at(candidate.from);
        if (ring.used || links.at(candidate.to).used)
            continue;
        ring.destination = candidate.to;
        ring.used = true;
        for (auto e : ring.neighbors)
            links.at(e.to).used = true;
        maximum = std::max(maximum, candidate.loss);
        ++count;
    }
    if (!count)
        return 0;
    unsigned n = 0;
    for (Face f : faces) {
        f.a = links.at(f.a).destination;
        f.b = links.at(f.b).destination;
        f.c = links.at(f.c).destination;
        if (f.a != f.b && f.a != f.c && f.b != f.c)
            faces[n++] = f;
    }
    faces.resize(n);
    bound += maximum;
    return count;
}
} /** namespace */

double simplify(const ModelVertex* vertices, std::vector<Face>& faces) {
    double bound = 0;
    const unsigned goal = std::max(48u, unsigned(faces.size() * 0.48));
    for (int pass = 0; pass < 5 && faces.size() > goal; pass++)
        if (!reduce(vertices, faces, goal, bound))
            break;
    return bound;
}
} /** namespace tenon */
