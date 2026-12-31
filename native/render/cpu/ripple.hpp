#ifndef TENON_RIPPLE_HPP
#define TENON_RIPPLE_HPP
#include "sky.hpp"

namespace tenon::outdoors {
inline V ring(V p, double time) {
    double x = 1.85 * p.x, z = 1.85 * p.z;
    uint32_t k = uint32_t(int64_t(std::floor(x))) + uint32_t(int64_t(std::floor(z))) * 4099u;
    double u = x - std::floor(x) - 0.33 - 0.34 * uniform(k);
    double v = z - std::floor(z) - 0.33 - 0.34 * uniform(k + 37);
    double r = std::sqrt(u * u + v * v);
    double age = time * 2.65 + uniform(k + 18);
    double q = age - std::floor(age);
    double a = r - 0.32 * q;
    double amp = 0.19 * std::sin(a * 96) * std::exp(-a * a * 470) * (1 - q) / (r + 0.001);
    return {u * amp, 0, v * amp};
}

inline V ripple(V p, const Fluid& mat, const Climate& w, double depth) {
    double x = p.x, z = p.z - w.time * mat.flow;
    double amp = (0.008 + 0.00175 * w.speed) * (1 - smooth(24, 104, depth));
    double a = std::sin(8.7 * x + 16 * z - 9.6 * w.time + 1.4 * std::cos(2 * x + z));
    double b = std::sin(36 * x - 10.5 * z - 12.8 * w.time);
    double c = std::cos(23 * x + 30 * z + 10.3 * w.time + 1.4 * b);
    V n = V{0.7 * a + 0.6 * b + 0.35 * c, 0, 1.15 * a - 0.33 * b + 0.4 * c} * amp;
    if (w.rain > 0 && depth < 24)
        n = n + ring(p, w.time) * w.rain;
    return n;
}

/** Keep the optional row-parallel path in step with engine/fluid/wake.bid. */
inline V wake(int object, V p, const Climate& w) {
    V slope{};
    for (unsigned i = 0; i < w.wakes; ++i) {
        const Wake& a = w.wake[i];
        if (a.object != object)
            continue;
        double x = (p.x - a.x) * a.scale, z = (p.z - a.z) * a.scale;
        double u = 0.47 - (a.dx * x + a.dz * z);
        if (u < 0 || u > 4.8)
            continue;
        double v = a.dx * z - a.dz * x;
        double q = std::abs(v) - 0.35355339 * u;
        if (q > 0.4)
            continue;
        double gain = a.power * smooth(0, 0.32, u) * (1 - smooth(1.25, 4.8, u));
        double envelope = std::exp(-q * q * 54);
        double trail = std::exp(-v * v * 16) * smooth(0.7, 1.05, u);
        double r = 2 * q + 0.17 * std::sin(u * 4.2 - 2.7 * w.time);
        double ridge = gain * envelope * std::cos(19 * r - 3 * w.time) * (v > 0 ? 0.15 : -0.15);
        double cross = gain * trail * std::sin(19 * u + 4.3 * w.time) * 0.096;
        double air = gain * (0.84 * std::exp(-q * q * 173) + trail * 0.79);
        slope = slope + V{cross * a.dx - ridge * a.dz, air, cross * a.dz + ridge * a.dx};
    }
    return slope;
}

inline double foam(const Fluid& mat, V p, double t, const Climate& w, double depth, double air) {
    if (depth > 55)
        return 0;
    double u = p.x, v = p.z - w.time * mat.flow;
    double factor = std::max(air, 1.0 - smooth(0.04, 0.74, t));
    if (mat.kind == 1)
        factor = std::max(factor, smooth(0.335, 0.64, p.y - mat.level));
    if (mat.kind == 2) {
        double e = (p.z - mat.impact) * 0.73;
        double white = std::exp(-e * e) * std::exp(-0.17 * u * u);
        factor = std::max(factor, white + 0.12 * std::sin(u * 17 + v));
    }
    if (factor < 0.025)
        return 0;
    double q = noise(u * 5.7, v * 5.3) + 0.43 * noise(u * 22.4, v * 18.2);
    return mat.foam * smooth(0.64, 1.08, q + factor * 0.32) * smooth(0.03, 0.65, factor);
}

inline V waterfall(const Fluid& mat, V p, V n, const Sky& sky) {
    double h = std::max(0.0, mat.level - p.y);
    double t = std::sqrt(2 * h / 9.81) - sky.w.time;
    double x = p.x + 0.015 * std::sin(h * 3.2 - 8.4 * sky.w.time);
    double fine = noise(53 * x, 6.7 * t), coarse = noise(7.5 * x, 3.3 * t);
    double band = noise(2.72 * x + 0.24 * coarse, t * 3.1);
    double sheet = smooth(0.19, 0.92, 0.16 * coarse + 0.13 * fine + 0.74 * band + 0.045 * h);
    double air = smooth(0.0, 0.95, h * 0.21);
    double q =
        std::clamp(0.056 + 0.343 * coarse + 0.274 * fine + 0.48 * sheet + 0.045 * air, 0.0, 1.0);
    V scatter = mix(vector(mat.tint), V{0.43, 0.66, 0.73} + sky.mist * 0.44, q * q);
    double light = std::abs(dot(n, sky.sun)), sparkle = 0.75 * smooth(0.67, 0.83, fine) * air;
    return scatter * sky.w.fill *
           ((0.49 + 0.91 * light + 0.31 * fine + sparkle) * (0.51 + 0.57 * coarse));
}
} /** namespace tenon::outdoors */
#endif
