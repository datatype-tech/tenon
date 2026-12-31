#ifndef TENON_PREVIEW_SPECULAR_HPP
#define TENON_PREVIEW_SPECULAR_HPP
#include "preview_glass.hpp"

namespace tenon {
inline V preview_sky(const Lighting& l, V d) {
    const auto& env = l.s.dome;
    return env.image.width ? xyz(dome_radiance(&env, l.pixels, d.vec(), 0)) : xyz(l.s.horizon);
}

inline V ambient(const Lighting& l, V p, V d, V n, const Surface& mat) {
    const auto& env = l.s.dome;
    const auto& volume = l.s.baked;
    const bool probes = l.s.options & 8u;
    if (probes && !env.image.width)
        return {};
    if (!env.image.width && !volume.layout.width)
        return mat.base * (mat.occlusion * (0.092 + 0.041 * n.y));
    const double nv = std::clamp(-dot(n, d), 0.0, 1.0);
    const V f = ggx::fresnel(mat.specular, nv);
    V kd = mat.base * (V{1, 1, 1} - f) * (1 - mat.metal);
    V diffuse{};
    if (!probes) {
        diffuse = env.image.width ? xyz(dome_diffuse(&env, n.vec())) * kd
                                  : mat.base * (0.092 + 0.041 * n.y);
        if (volume.layout.width) {
            Vec4 gi = probe_light(&volume, l.pixels, p.vec(), n.vec());
            diffuse = mix(diffuse, xyz(gi) * kd, gi.w);
        }
    }
    if (!env.image.width)
        return diffuse * mat.occlusion;
    const V r = d + n * (2 * nv);
    V spec = xyz(dome_radiance(&env, l.pixels, r.vec(), mat.rough)) * f * (1 - .48 * mat.rough);
    return (diffuse + spec) * mat.occlusion;
}

/** Primary coverage, depth and object motion always belong to the mirror.
 * A secondary ray has its own hit record and composites coverage in HDR. */
inline V opaque(const Lighting& l, const Hit& h, V d, const Surface& mat) {
    V base = l.direct(h, d, mat) + ambient(l, h.p, d, h.n, mat);
    if (!(l.s.options & 32u) || mat.rough >= .345)
        return base;
    const V outward = glass::outward(h);
    const V ng = dot(outward, d) < 0 ? outward : outward * -1;
    V ray{};
    const V w = glass::mirror_weight(mat, d, h.n, ng, ray);
    if (glass::peak(w) < .01)
        return base;
    const V origin = h.p + ng * glass::offset(h.p);
    const bool dome = l.s.dome.image.width;
    const V previous = dome ? xyz(dome_radiance(&l.s.dome, l.pixels, ray.vec(), mat.rough)) : V{};
    const bool blended = l.s.options & 4u;
    double remain = 1;
    float near = .0001f;
    for (int layer = 0; layer <= 16 && remain >= .0001; ++layer) {
        Hit reflected;
        if (!l.hit(origin, ray, near, 1e6f, reflected)) {
            if (!dome)
                base = base + w * glass::sky(l, ray) * remain;
            break;
        }
        const auto sample = l.surface(reflected, ray);
        const V color =
            l.direct(reflected, ray, sample) + ambient(l, reflected.p, ray, reflected.n, sample);
        const double a = !blended || layer == 16 ? 1 : l.alpha(reflected);
        base = base + w * (color - previous) * (a * remain);
        remain *= 1 - a;
        near = reflected.t + std::max(.00001f, reflected.t * 1e-6f);
    }
    return base;
}
} /** namespace tenon */
#endif
