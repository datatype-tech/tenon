#ifndef TENON_CPU_MAPPED_HPP
#define TENON_CPU_MAPPED_HPP
#include "../vector.hpp"
extern "C" {
#include "../sampler.h"
}

namespace tenon {
struct Hit {
    V p, n;
    float t, id;
    unsigned material;
    const Vertex* triangle;
    float u, v;
};

namespace detail {
struct Plane {
    double ax, ay, bx, by;
    double det() const {
        return ax * by - ay * bx;
    }
    double width(double projection) const {
        return projection * std::sqrt(std::abs(det()));
    }

    Plane transform(const Mapping& op) const {
        const auto r = op.rotation_mask;
        double a = op.uv.z * r.x, b = op.uv.w * r.y, c = op.uv.z * r.y, d = op.uv.w * r.x;
        return {a * ax - b * ay, c * ax + d * ay, a * bx - b * by, c * bx + d * by};
    }
};

/** Preserve tangent handedness on mirrored UVs and the back of two-sided geometry. */
inline V detail_normal(V a, V b, V n, V incoming, const Plane& plane, V sample, Texture map,
                       double projection, float& rough) {
    const double det = plane.det();
    if (std::abs(det) < 1e-12)
        return n;
    V geom = cross(a, b);
    const V dx = (a * plane.by - b * plane.ay) * (1 / det);
    const V tangent = unit(dx - n * dot(n, dx));
    if (dot(tangent, tangent) < .5)
        return n;
    const V bitangent = cross(n, tangent) * (dot(geom, n) * det < 0 ? -1 : 1);
    const V tilt = tangent * (2 * sample.x - 1) + bitangent * (2 * sample.y - 1);
    V mapped = unit(tilt * map_amount(map) + n * (2 * sample.z - 1));
    if (dot(mapped, geom) * dot(geom, n) <= 0)
        return n;
    rough =
        map_roughness(rough, map, float(projection * projection * std::abs(det)),
                      float(2 * sample.x - 1), float(2 * sample.y - 1), float(2 * sample.z - 1));
    return dot(incoming, mapped) > 0 ? mapped * (-1) : mapped;
}
} /** namespace detail */

/** Choose the mip from the projected pixel footprint. Both UV sets use the same
 * projected area but have independent Jacobians and per-map transformations. */
inline float apply_maps(Material& m, Hit& h, const Scene& s, const uint32_t* pixels, V incoming,
                        PageFeedback* feedback) {
    const Vertex* v = h.triangle;
    const Vec4 uv = map_barycentric(v, h.u, h.v);
    const Vec4 p = v[0].coordinate, q = v[1].coordinate, r = v[2].coordinate;
    const detail::Plane first = {q.x - p.x, q.y - p.y, r.x - p.x, r.y - p.y};
    const detail::Plane second = {q.z - p.z, q.w - p.w, r.z - p.z, r.w - p.w};
    const V a = xyz(v[1].position) - xyz(v[0].position);
    const V b = xyz(v[2].position) - xyz(v[0].position);
    const double area = std::max(1e-16, std::abs(dot(cross(a, b), incoming)));
    const V up = xyz(s.current.up);
    double projection = 2 * std::sqrt(dot(up, up) / area) / s.height;
    if (!s.current.origin.w)
        projection *= h.t;
    const float span0 = float(first.width(projection));
    const float span1 = m.maps[0].flags & MAP_SECONDARY ? float(second.width(projection)) : 0;
    MapCone cone = {};
    if (film_anisotropy(s.options) > 1) {
        const V e = a - incoming * dot(a, incoming), f = b - incoming * dot(b, incoming);
        const double k = projection * projection / area;
        cone.du = {q.x - p.x, q.y - p.y, q.z - p.z, q.w - p.w};
        cone.dv = {r.x - p.x, r.y - p.y, r.z - p.z, r.w - p.w};
        cone.aa = float(dot(f, f) * k);
        cone.ab = float(-dot(e, f) * k);
        cone.bb = float(dot(e, e) * k);
        cone.limit = int(film_anisotropy(s.options));
    }
    const Mapping* ops = s.mapping[h.material];
    auto fetch = [&](int slot) {
        return xyz(map_sample(pixels, m.maps, ops, slot, uv, span0, span1, &cone, feedback));
    };
    if (m.maps[0].width)
        m.color = (xyz(m.color) * fetch(0)).vec(m.color.w);
    if (m.maps[1].width) {
        V mr = fetch(1);
        m.color.w *= float(mr.z);
        m.emission.w *= float(mr.y);
    }
    if (m.maps[2].width)
        m.emission = (xyz(m.emission) * fetch(2)).vec(m.emission.w);
    if (m.maps[3].width) {
        const auto flags = m.maps[3].flags;
        auto plane = flags & MAP_UV1 ? second : first;
        if (flags & MAP_TRANSFORM)
            plane = plane.transform(ops[3]);
        const V normal = unit(xyz(v[0].normal) * (1 - h.u - h.v) + xyz(v[1].normal) * h.u +
                              xyz(v[2].normal) * h.v);
        const V n = detail::detail_normal(a, b, normal, incoming, plane, fetch(3), m.maps[3],
                                          projection, m.emission.w);
        h.n = dot(n, incoming) > 0 ? n * (-1) : n;
    }
    return m.maps[4].width ? 1 - map_amount(m.maps[4]) * (1 - float(fetch(4).x)) : 1;
}
} /** namespace tenon */
#endif
