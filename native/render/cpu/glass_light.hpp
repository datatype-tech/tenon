#ifndef TENON_GLASS_LIGHT_HPP
#define TENON_GLASS_LIGHT_HPP
#include "light.hpp"
#include "sampling.hpp"

namespace tenon::glass {
inline constexpr V white{1, 1, 1};
inline constexpr double pi = 3.141592653589793;
inline double peak(V v) {
    return std::max({v.x, v.y, v.z});
}
inline double offset(V p) {
    return std::max(.00015, .000002 * peak({std::abs(p.x), std::abs(p.y), std::abs(p.z)}));
}
inline V attenuate(V v, V sigma, double distance) {
    if (peak(sigma) == 0)
        return v;
    return v * V{std::exp(-sigma.x * distance), std::exp(-sigma.y * distance),
                 std::exp(-sigma.z * distance)};
}
inline double dielectric(double ior) {
    const double r = (ior - 1) / (ior + 1);
    return r * r;
}
inline V fresnel(V f0, double cosine) {
    const double t = 1 - std::clamp(cosine, 0.0, 1.0);
    return mix(f0, white, t * t * t * t * t);
}
inline double loss(double ior, double cosine) {
    return ior == 1 ? 0 : fresnel(white * dielectric(ior), cosine).x;
}

// Recover the outward face normal before applying a normal map. The winding
// of a triangle can be inverted by a negative object scale.
inline V outward(const Hit& h) {
    const auto* t = h.triangle;
    const V a = xyz(t->position);
    V g = unit(cross(xyz(t[1].position) - a, xyz(t[2].position) - a));
    const V n = xyz(t->normal) * (1 - h.u - h.v) + xyz(t[1].normal) * h.u + xyz(t[2].normal) * h.v;
    return dot(g, n) < 0 ? g * -1 : g;
}

inline V visibility(const Lighting& l, V p, V d, double distance) {
    double entry = 0, start = .0001;
    V power = white;
    for (int layer = 0; layer < 24; ++layer) {
        Hit h;
        if (start >= distance || !l.hit(p, d, float(start), float(distance), h))
            return power;
        const auto& m = l.s.materials[h.material];
        if (m.surface.x <= 0)
            return {};
        const double cosine = dot(d, outward(h));
        const Surface a = l.surface(h, d);
        const double t = (1 - loss(m.surface.y, std::abs(cosine))) * m.surface.x * (1 - a.metal);
        power = power * t;
        if (cosine < 0) {
            power = power * a.base;
            if (m.absorption.w > 0)
                entry = h.t;
        } else {
            power = attenuate(power, xyz(m.absorption), h.t - entry);
        }
        if (peak(power) < .0001)
            return {};
        start = h.t + offset(h.p);
    }
    return {};
}

// Same GGX and height-correlated visibility terms as cpu.bsdf.evaluate.
inline V evaluate(V normal, V view, V light, const Surface& a, V f0, double transmit,
                  double spread) {
    const V half = unit(light + view);
    const double nv = std::max(.0001, dot(normal, view)), nl = std::max(0.0, dot(normal, light));
    const double nh = std::max(0.0, dot(normal, half));
    const double alpha = std::max(std::clamp(spread * .35, .003, 1.), double(a.rough) * a.rough);
    const double a2 = alpha * alpha, b = nh * nh * (a2 - 1) + 1;
    const double g = .5 / std::max(1e-5, nl * std::sqrt(nv * nv * (1 - a2) + a2) +
                                             nv * std::sqrt(nl * nl * (1 - a2) + a2));
    const V f = fresnel(f0, dot(view, half));
    return ((white - f) * a.base * ((1 - a.metal) * (1 - transmit) / pi) +
            f * (g * a2 / (pi * b * b))) *
           nl;
}
inline V local(V n, double x, double y, double z) {
    const V axis = std::abs(n.y) < .99 ? V{0, 1, 0} : V{1, 0, 0};
    const V tangent = unit(cross(axis, n));
    return tangent * x + cross(n, tangent) * y + n * z;
}

inline V direct(const Lighting& lighting, V p, V n, V view, const Surface& a, V f0, double transmit,
                uint32_t seed) {
    using sampling::stride;
    using sampling::uniform;
    V sum = a.emission;
    for (unsigned i = 0; i < lighting.s.light_count; ++i) {
        const auto& light = lighting.s.lights[i];
        const uint32_t key = seed + 2 * i * stride;
        const V axis = xyz(light.direction);
        V d = axis * -1, energy = xyz(light.energy);
        double distance = 1e6, spread = light.direction.w;
        const int kind = int(light.position.w);
        if (kind) {
            d = xyz(light.position) - p;
            if (kind == 3)
                d = d + local(axis, (uniform(key) - .5) * light.cone.x,
                              (uniform(key + stride) - .5) * light.cone.y, 0);
            distance = std::sqrt(dot(d, d));
            if (distance < .001 || distance > light.energy.w)
                continue;
            d = d * (1. / distance);
            spread /= distance;
            energy = energy * (1. / std::max(.01, distance * distance));
            if (kind == 3)
                energy = energy * std::max(0., -dot(axis, d));
            if (kind == 2)
                energy = energy * rock::smooth(light.cone.y, light.cone.x, -dot(axis, d));
        }
        if (spread > 0) {
            double r = std::sqrt(uniform(key)) * spread, phi = 2 * pi * uniform(key + stride);
            d = unit(local(d, r * std::cos(phi), r * std::sin(phi), 1));
        }
        if (dot(n, d) <= 0 || peak(energy) <= 0)
            continue;
        const V power = visibility(lighting, p, d, distance - .0002);
        if (peak(power) > 0)
            sum = sum + energy * power * evaluate(n, view, d, a, f0, transmit, spread);
    }
    return sum;
}
} // namespace tenon::glass
#endif
