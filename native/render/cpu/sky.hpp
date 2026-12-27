#ifndef TENON_SKY_HPP
#define TENON_SKY_HPP
#include "rock.hpp"

namespace tenon::outdoors {
using rock::smooth;

inline double uniform(uint32_t i) {
    i = i * 747796405u + 2891336453u;
    i = (i + i / 65536u) * 1597334677u + 3812015801u;
    return (((i + i / 32768u) * 668265263u + 374761393u) >> 8u) / 16777216.0;
}

inline uint32_t index(double x, double y) {
    return uint32_t(int64_t(x)) + uint32_t(int64_t(y)) * 32749u;
}
inline double noise(double x, double y) {
    const double i = std::floor(x), j = std::floor(y);
    const uint32_t n = index(i, j);
    double u = smooth(0, 1, x - i), v = smooth(0, 1, y - j);
    double a = uniform(n), b = uniform(n + 32749u);
    a += (uniform(n + 1u) - a) * u;
    b += (uniform(n + 32750u) - b) * u;
    return a + (b - a) * v;
}

inline V vector(const double v[3]) { return {v[0], v[1], v[2]}; }

inline double starlight(V d, double amount) {
    if (amount <= 0 || d.y <= 0) return 0;
    double scale = 354 / (1 + d.y);
    double u = d.x * scale, v = d.z * scale;
    double x = std::floor(u), y = std::floor(v);
    uint32_t i = index(x, y);
    double brightness = uniform(i + uint32_t(uniform(i + 71239) * 16777216.0));
    if (brightness <= 0.976) return 0;
    double dx = u - x - 0.21 - 0.58 * uniform(i + 5391);
    double dy = v - y - 0.21 - 0.58 * uniform(i + 7831);
    return amount * smooth(0.02, 0.31, d.y) * smooth(0.976, 1.0, brightness) *
           (1 - smooth(0, 0.064, dx * dx + dy * dy));
}

struct Sky {
    const Climate& w;
    const V sun, light, mist, haze, top, grade;
    explicit Sky(const Climate& climate)
        : w(climate), sun(vector(w.color[0])), light(vector(w.color[1])), mist(vector(w.color[2])),
          haze(vector(w.color[3])), top(vector(w.color[4])), grade(vector(w.color[5])) {}

    double lunar(V d) const {
        if (w.stars <= 0) return 1;
        const V axis = std::abs(sun.y) < 0.98 ? V{0, 1, 0} : V{0, 0, 1};
        V east = unit(cross(axis, sun));
        double u = dot(d, east) * 53, v = dot(d, cross(sun, east)) * 53;
        double rim = std::sqrt(std::clamp(1 - u * u - v * v, 0.0, 1.0));
        double albedo = noise(3.8 * u + 7.42, 3.8 * v) + 0.38 * noise(15 * u, 15 * v);
        double surface = (0.25 + 0.68 * smooth(0.37, 0.92, albedo)) * (0.62 + 0.38 * rim);
        return 1 - w.stars * (1 - surface);
    }
    V sky(V d, bool disc) const {
        double up = std::clamp(d.y, 0.0, 1.0);
        double u = std::pow(up, 0.53);
        double facing = std::clamp(dot(d, sun), 0.0, 1.0);
        double rim = facing * facing * facing * facing;
        V horizon = mix(haze, mist, 0.46 + 0.54 * rim);
        V rgb = mix(horizon, top, std::min(u * 1.17, 1.0));
        double glow = 0.19 * rim;
        if (facing > 0.48) glow += 0.65 * std::pow(facing, 64.0);
        if (facing > 0.93) glow += 1.9 * std::pow(facing, 670.0);
        glow *= 1 - w.rain;
        if (disc && w.cover < 0.8 && facing > 0.999799)
            glow += 20 * smooth(0.999799, 0.999865, facing) * lunar(d);
        if (w.stars > 0) rgb = rgb + V{0.54, 0.75, 1.13} * starlight(d, w.stars);
        return rgb + light * glow + V{0.28, 0.43, 0.74} * w.flash;
    }

    V fog(V d) const {
        double k = std::clamp(0.8 * dot(d, sun) + 0.2, 0.0, 1.0);
        return mix(haze, mist, 0.18 + 0.62 * k * k);
    }
    V clouds(V d, V color) const;
};
} // namespace tenon::outdoors
#endif
