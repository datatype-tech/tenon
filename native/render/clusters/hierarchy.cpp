#include "indexed.hpp"
#include "../../mesh.h"
#include <cstring>

namespace tenon {
namespace {
double component(V v, unsigned axis) {
    return axis == 0 ? v.x : axis == 1 ? v.y : v.z;
}

struct Build {
    const ModelVertex* v;
    Part& part;

    unsigned split(Face* begin, unsigned count) {
        unsigned index = part.nodes.size();
        part.nodes.emplace_back();
        V lo = v[begin[0].a].position, hi = lo;
        for (unsigned i = 0; i < count; ++i) {
            const Face& f = begin[i];
            for (unsigned key : {f.a, f.b, f.c}) {
                V p = v[key].position;
                lo = {std::min(lo.x, p.x), std::min(lo.y, p.y), std::min(lo.z, p.z)};
                hi = {std::max(hi.x, p.x), std::max(hi.y, p.y), std::max(hi.z, p.z)};
            }
        }
        Cluster node{};
        node.center = (lo + hi) * 0.5;
        V size = hi - lo;
        node.radius = 0.5 * std::sqrt(dot(size, size));
        if (count <= 96) {
            node.faces.assign(begin, begin + count);
            ++part.leaves;
        } else {
            unsigned axis = size.x > size.y ? 0 : 1;
            if (size.z > component(size, axis))
                axis = 2;
            auto key = [&](Face f) {
                return component(v[f.a].position + v[f.b].position + v[f.c].position, axis);
            };
            std::nth_element(begin, begin + count / 2, begin + count, [&](Face a, Face b) {
                double x = key(a), y = key(b);
                if (x != y)
                    return x < y;
                return std::tie(a.a, a.b, a.c) < std::tie(b.a, b.b, b.c);
            });
            node.first_child = split(begin, count / 2);
            node.second_child = split(begin + count / 2, count - count / 2);
            const auto& a = part.nodes[node.first_child];
            const auto& b = part.nodes[node.second_child];
            node.faces.reserve(a.faces.size() + b.faces.size());
            for (auto sub : {&a, &b})
                node.faces.insert(node.faces.end(), sub->faces.begin(), sub->faces.end());
            node.error = std::max(a.error, b.error) + simplify(v, node.faces);
            node.faces.shrink_to_fit();
        }
        part.nodes[index] = std::move(node);
        return index;
    }
};

struct Selection {
    const Detail& view;
    const Matrix& matrix;
    const Part& part;
    IndexedMesh& mesh;
    double scale, pixels;
    uint64_t emitted = 0, simplified = 0, outside = 0;
    void visit(unsigned index) {
        const auto& node = part.nodes[index];
        if (node.first_child) {
            const Camera& cam = view.camera;
            V center = matrix.apply(node.center) - xyz(cam.origin);
            double radius = node.radius * scale;
            double z = dot(center, xyz(cam.forward));
            bool hidden = z + radius < cam.lens.z || z - radius > cam.lens.w;
            for (V axis : {xyz(cam.right), xyz(cam.up)}) {
                double length = std::sqrt(dot(axis, axis));
                double distance = std::abs(dot(center, axis)) / length;
                double reach = cam.origin.w ? length + radius
                                            : z * length + radius * std::sqrt(1 + length * length);
                if (distance > reach)
                    hidden = true;
            }
            double depth = cam.origin.w ? 1.0 : std::max(double(cam.lens.z), z - radius);
            /** Out-of-view triangles can still cast shadows or appear in a mirror.
             * Keep a coarse stand-in for them, never remove an entire occluder. */
            if (!hidden && node.error * scale * pixels > view.pixels * depth) {
                visit(node.first_child);
                visit(node.second_child);
                return;
            }
            outside += hidden;
            ++simplified;
        }
        mesh.selected.insert(mesh.selected.end(), node.faces.begin(), node.faces.end());
        ++emitted;
    }
};
} /** namespace */

const Face* select(Frame* frame, IndexedMesh& mesh, unsigned first, unsigned& count) {
    const Face* faces = mesh.faces.get() + first;
    Detail& view = frame->detail;
    auto* stats = view.stats;
    stats[0] += count;
    if (view.pixels <= 0 || count < 97)
        return faces;
    auto key = std::make_pair(first, count);
    auto it = mesh.parts.find(key);
    if (it == mesh.parts.end()) {
        Part part;
        for (unsigned i = 0; i < count; ++i) {
            Face f = faces[i];
            if (!f.present)
                return nullptr;
            for (unsigned k : {f.a, f.b, f.c}) {
                const auto& p = mesh.vertices[k];
                if (!p.present || !std::isfinite(dot(p.position, p.position)))
                    return nullptr;
                part.animated |= p.animated;
            }
        }
        if (!part.animated) {
            std::vector<Face> ordered(faces, faces + count);
            Build{mesh.vertices.get(), part}.split(ordered.data(), count);
            ++stats[5];
        }
        it = mesh.parts.emplace(key, std::move(part)).first;
    }
    const Part& part = it->second;
    if (part.animated) {
        stats[4] += count;
        return faces;
    }
    /** Bound the maximum stretch under non-uniform scale and shear. */
    const Matrix& world = mesh.matrices[0];
    double col = 0, row = 0;
    for (V r : world.rows)
        row = std::max(row, std::abs(r.x) + std::abs(r.y) + std::abs(r.z));
    for (unsigned k = 0; k < 3; k++) {
        double n = 0;
        for (V r : world.rows)
            n += std::abs(component(r, k));
        col = std::max(col, n);
    }
    const V up = xyz(view.camera.up);
    Selection draw{
        view, world, part, mesh, std::sqrt(row * col), 0.5 * view.height / std::sqrt(dot(up, up))};
    mesh.selected.clear();
    draw.visit(0);
    stats[1] += part.leaves;
    stats[2] += draw.emitted;
    stats[3] += draw.simplified;
    stats[6] += count - mesh.selected.size();
    stats[7] += draw.outside;
    count = mesh.selected.size();
    return mesh.selected.data();
}
} /** namespace tenon */
