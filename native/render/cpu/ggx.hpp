#ifndef TENON_CPU_GGX_HPP
#define TENON_CPU_GGX_HPP
#include "../vector.hpp"

namespace tenon::ggx {
inline constexpr V white{1, 1, 1};
inline constexpr double pi = 3.141592653589793;

inline double dielectric(double ior) {
    const double r = (ior - 1) / (ior + 1);
    return r * r;
}
inline V fresnel(V f0, double cosine) {
    const double t = 1 - std::clamp(cosine, 0.0, 1.0);
    return mix(f0, white, t * t * t * t * t);
}

/** Same GGX and height-correlated visibility terms as cpu.bsdf.evaluate. */
inline V evaluate(V normal, V view, V light, V base, double metal, double rough, V f0,
                  double transmit, double spread) {
    const V half = unit(light + view);
    const double nv = std::max(.0001, dot(normal, view)), nl = std::max(0.0, dot(normal, light));
    const double nh = std::max(0.0, dot(normal, half));
    const double alpha = std::max(std::clamp(spread * .35, .003, 1.), rough * rough);
    const double a2 = alpha * alpha, b = nh * nh * (a2 - 1) + 1;
    const double g = .5 / std::max(1e-5, nl * std::sqrt(nv * nv * (1 - a2) + a2) +
                                             nv * std::sqrt(nl * nl * (1 - a2) + a2));
    const V f = fresnel(f0, dot(view, half));
    return ((white - f) * base * ((1 - metal) * (1 - transmit) / pi) +
            f * (g * a2 / (pi * b * b))) *
           nl;
}
} /** namespace tenon::ggx */
#endif
