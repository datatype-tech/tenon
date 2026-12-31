#ifndef TENON_CPU_LIGHT_HPP
#define TENON_CPU_LIGHT_HPP
#include "../../rays.h"
#include "ggx.hpp"
#include "parallel.hpp"
#include "mapped.hpp"
#include "rock.hpp"
#include "../vector.hpp"
#include <algorithm>
#include <cmath>
#include <embree4/rtcore.h>

extern "C" {
RTCScene cpu_scene(Bvh* bvh);
}

namespace tenon {
struct Surface {
    V base, specular, emission;
    float rough, metal, occlusion;
    void load(const Material& m, float ao = 1) {
        occlusion = ao;
        base = xyz(m.color);
        emission = xyz(m.emission);
        rough = m.emission.w;
        metal = m.color.w;
        specular = mix(ggx::white * ggx::dielectric(m.surface.y), base, metal);
    }
};

/** Only immutable scene data are shared. Embree hit records and occlusion rays
 * stay on the stack, independent of the scalar last-hit state in native.rays. */
struct Lighting {
    const Scene& s;
    const Vertex* vertices;
    RTCScene tree;
    const uint32_t* pixels;
    PageFeedback* feedback;
    Surface surfaces[MAX_MATERIALS];
    bool mapped[MAX_MATERIALS]{};
    explicit Lighting(const Frame& f)
        : s(f.scene), vertices(f.vertices), tree(cpu_scene(f.bvh)), pixels(f.texels),
          feedback(f.feedback) {
        for (unsigned k = 0; k < f.material_count; ++k) {
            if (!f.used[k])
                continue;
            surfaces[k].load(s.materials[k]);
            for (auto t : s.materials[k].maps)
                mapped[k] |= t.width > 0;
        }
    }

    static RTCRay ray(V p, V d, float near, float far) {
        return {float(p.x), float(p.y), float(p.z), near, float(d.x), float(d.y),
                float(d.z), 0,          far,        ~0u,  0,          0};
    }

    bool hit(V p, V d, float near, float far, Hit& out) const {
        RTCRayHit h{};
        h.ray = ray(p, d, near, far);
        h.hit.geomID = RTC_INVALID_GEOMETRY_ID;
        rtcIntersect1(tree, &h);
        if (h.hit.geomID == RTC_INVALID_GEOMETRY_ID)
            return false;
        const Vertex* v = vertices + 3 * h.hit.primID;
        float u = h.hit.u, w = h.hit.v;
        V n = unit(xyz(v[0].normal) * (1 - u - w) + xyz(v[1].normal) * u + xyz(v[2].normal) * w);
        out = {p + d * h.ray.tfar,
               dot(n, d) > 0 ? n * (-1) : n,
               h.ray.tfar,
               v[0].normal.w,
               unsigned(v[0].position.w),
               v,
               u,
               w};
        return true;
    }

    bool blocked(V p, V d, float far) const {
        RTCRay r = ray(p, d, 0.001f, far);
        rtcOccluded1(tree, &r);
        return r.tfar < 0;
    }

    float alpha(const Hit& h) const {
        const Texture* t = s.materials[h.material].maps;
        if (!(t->flags & MAP_BLEND))
            return 1;
        return opacity(pixels, t, s.mapping[h.material], map_barycentric(h.triangle, h.u, h.v));
    }
    double visibility(V p, V d, float far) const {
        if (!(s.options & 4))
            return blocked(p, d, far) ? 0 : 1;
        double power = 1;
        float near = .001f;
        for (int i = 0; i < 24 && near < far; ++i) {
            Hit h;
            if (!hit(p, d, near, far, h))
                return power;
            power *= 1 - alpha(h);
            if (power < .0001)
                return 0;
            near = h.t + std::max(.00001f, h.t * 1e-6f);
        }
        return power;
    }

    Surface surface(Hit& hit, V incoming, bool patterns = true) const {
        const Material& base = s.materials[hit.material];
        bool rock = patterns && base.surface.z >= 4;
        if (!mapped[hit.material] && !rock)
            return surfaces[hit.material];
        Material mat = base;
        float occlusion =
            mapped[hit.material] ? apply_maps(mat, hit, s, pixels, incoming, feedback) : 1;
        if (rock)
            mat.color = geology(mat, hit.p).vec(mat.color.w);
        Surface out;
        out.load(mat, occlusion);
        return out;
    }
    V direct(Hit& hit, V incoming) const {
        const Surface m = surface(hit, incoming);
        return direct(hit, incoming, m);
    }
    V direct(const Hit& hit, V incoming, const Surface& m) const {
        V color = m.emission;
        for (unsigned i = 0; i < s.light_count; ++i) {
            const Light& l = s.lights[i];
            V direction = xyz(l.direction) * (-1);
            if (l.energy.x <= 0 && l.energy.y <= 0 && l.energy.z <= 0)
                continue;
            double power = 1, spread = l.direction.w;
            float far = 1e5f;
            if (l.position.w > 0) {
                V offset = xyz(l.position) - hit.p;
                double length2 = dot(offset, offset);
                if (length2 < 1e-5 || length2 > double(l.energy.w) * l.energy.w)
                    continue;
                double dist = std::sqrt(length2);
                direction = offset * (1.0 / dist);
                power = 1.0 / std::max(0.05, length2);
                far = float(dist);
                /** Approximate the rectangular emitter by a disc with the same area. */
                if (l.position.w == 3)
                    spread = std::max(spread, std::sqrt(l.cone.x * l.cone.y / ggx::pi));
                spread /= dist;
                if (l.position.w >= 2) {
                    double cosine = -dot(direction, xyz(l.direction));
                    if (l.position.w == 3)
                        power *= std::max(0.0, cosine);
                    else {
                        double a =
                            std::clamp((cosine - l.cone.y) / (l.cone.x - l.cone.y), 0.0, 1.0);
                        power *= a * a * (3 - 2 * a);
                    }
                }
            }
            double nl = dot(hit.n, direction);
            if (nl <= 0 || power <= 0)
                continue;
            power *= visibility(hit.p, direction, far);
            if (power <= 0)
                continue;
            /** A single deterministic sample cannot resolve arbitrarily narrow highlights. */
            const double rough = std::max(.24, double(m.rough));
            V brdf = ggx::evaluate(hit.n, incoming * -1, direction, m.base, m.metal, rough,
                                   m.specular, 0, spread);
            color = color + brdf * xyz(l.energy) * power;
        }
        return color;
    }
};
} /** namespace tenon */
#endif
