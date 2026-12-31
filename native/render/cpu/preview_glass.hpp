#ifndef TENON_PREVIEW_GLASS_HPP
#define TENON_PREVIEW_GLASS_HPP
#include "glass_light.hpp"
#include "../dome.h"
#include "../irradiance.h"

namespace tenon::glass {
/** The reference path remains in Bid for coverage layers, local volumes
 * and procedural patterns which do not have a native implementation. */
inline bool supported(const Frame& f) {
    if (!(f.scene.options & 32u) || f.blended || f.scene.volume_count)
        return false;
    for (unsigned i = 0; i < f.material_count; ++i) {
        if (!f.used[i])
            continue;
        const float pattern = f.scene.materials[i].surface.z;
        if (pattern > 0 && pattern < 4)
            return false;
    }
    return true;
}

inline V sky(const Lighting& l, V d) {
    const auto& s = l.s;
    if (s.dome.image.width)
        return xyz(dome_radiance(&s.dome, l.pixels, d.vec(), 0));
    V value = mix(xyz(s.horizon), xyz(d.y > 0 ? s.zenith : s.ground), std::pow(std::abs(d.y), .55));
    const auto& key = s.lights[0];
    if (s.light_count && key.position.w == 0) {
        const double a = std::max(0., -dot(d, xyz(key.direction)));
        value = value + xyz(key.energy) * (.075 * std::pow(a, 24) + 1.5 * std::pow(a, 800));
    }
    return value;
}

inline V indirect(const Lighting& l, const Hit& h, V d, const Surface& a, V f0, double transmit) {
    const auto& s = l.s;
    const bool dome = s.dome.image.width;
    if (!dome && !s.baked.layout.width)
        return {};
    const double nv = -dot(h.n, d);
    const V f = fresnel(f0, nv);
    V light{};
    if (dome)
        light = xyz(dome_diffuse(&s.dome, h.n.vec()));
    if (s.baked.layout.width) {
        const Vec4 gi = probe_light(&s.baked, l.pixels, h.p.vec(), h.n.vec());
        light = mix(light, xyz(gi), gi.w);
    }
    V result = light * a.base * (white - f) * ((1 - transmit) * (1 - a.metal));
    if (dome) {
        const V r = d + h.n * (2 * nv);
        V spec = xyz(dome_radiance(&s.dome, l.pixels, r.vec(), a.rough));
        result = result + spec * f * (1 - .48 * a.rough);
    }
    return result * a.occlusion;
}

/** A smooth normal can send a refracted ray back across its own face.
 * Retry at the face normal. Total internal reflection retains absorption. */
inline V outgoing(V d, V n, V ng, double eta) {
    for (int pass = 0; pass <= 1; ++pass) {
        const double c = dot(n, d), k = 1 - eta * eta * (1 - c * c);
        V r = k < 0 ? d - n * (2 * c) : unit(d * eta - n * (eta * c + std::sqrt(k)));
        if (pass || (k < 0 ? dot(r, ng) > 0 : dot(r, ng) < 0))
            return r;
        n = ng;
    }
    return {};
}

/** Fade the single-direction mirror lobe into filtered sky as it broadens.
 * This is the same cut-off as engine/render/cpu/integrator.bid and liveMirror. */
inline V mirror_weight(const Surface& a, V d, V n, V ng, V& ray) {
    if (a.rough >= .345)
        return {};
    const double nv = std::clamp(-dot(n, d), 0.0, 1.0);
    ray = d + n * (2 * nv);
    if (dot(ray, ng) <= 0)
        return {};
    const double u = std::clamp((a.rough - .10) / .245, 0.0, 1.0);
    const double w = (1 - u * u * (3 - 2 * u)) * (1 - .48 * a.rough) * a.occlusion;
    return fresnel(a.specular, nv) * w;
}

inline V preview(const Lighting& l, Hit h, Surface a, V d, uint32_t pixel) {
    using sampling::stride;
    const auto seq = sampling::hash(pixel + sampling::hash(l.s.seed));
    V sum{}, throughput = white, sigma{};
    for (unsigned depth = 0; depth <= 8; ++depth) {
        const auto& m = l.s.materials[h.material];
        const V g = outward(h);
        const bool entering = dot(g, d) < 0;
        const V ng = entering ? g : g * -1;
        if (dot(h.n, d) >= -.00001)
            h.n = ng;
        if (!depth && !entering && m.surface.x > 0)
            sigma = xyz(m.absorption);
        throughput = attenuate(throughput, sigma, h.t);
        const double ior = m.surface.y;
        const V f0 = mix(white * dielectric(ior), a.base, a.metal);
        const V delta = ng * offset(h.p);
        V p = h.p + delta;
        const auto seed = seq + (8u + depth * 72u) * stride;
        const V light = direct(l, p, h.n, d * -1, a, f0, m.surface.x, seed);
        sum = sum + throughput * (light + indirect(l, h, d, a, f0, m.surface.x));
        if (!depth && m.surface.x == 0 && a.rough < .345) {
            V ray{};
            const V w = mirror_weight(a, d, h.n, ng, ray);
            if (peak(w) < .01 || !l.hit(p, ray, .0001f, 1e6f, h)) {
                if (!l.s.dome.image.width && peak(w) >= .01)
                    sum = sum + throughput * w * sky(l, ray);
                break;
            }
            d = ray;
            throughput = throughput * w;
            if (l.s.dome.image.width)
                sum = sum - throughput * xyz(dome_radiance(&l.s.dome, l.pixels, d.vec(), a.rough));
            a = l.surface(h, d);
            continue;
        }
        if (depth == 8 || m.surface.x <= 0 || a.metal >= 1)
            break;
        const double t = (1 - a.metal) * m.surface.x * (1 - loss(ior, -dot(h.n, d)));
        throughput = throughput * t;
        d = outgoing(d, h.n, ng, entering ? 1 / ior : ior);
        if (dot(d, ng) < 0) {
            p = h.p - delta;
            sigma = entering ? xyz(m.absorption) : V{};
            if (entering)
                throughput = throughput * a.base;
        }
        if (peak(throughput) < .001)
            break;
        if (!l.hit(p, d, .0001f, 1e6f, h)) {
            sum = sum + throughput * sky(l, d);
            break;
        }
        a = l.surface(h, d);
    }
    return limit(sum, 64);
}
} /** namespace tenon::glass */
#endif
