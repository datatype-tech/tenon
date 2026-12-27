#ifndef TENON_PROCEDURAL_ROCK_HPP
#define TENON_PROCEDURAL_ROCK_HPP
#include "../vector.hpp"

namespace tenon {
namespace rock {
inline double random_cell(uint32_t n) {
    n = n * 747796405u + 2891336453u;
    n = (n + n / 65536u) * 1597334677u + 3812015801u;
    return ((n + n / 32768u) * 668265263u + 374761393u) / 4294967296.0;
}
inline double smooth(double lo, double hi, double x) {
    double u = std::clamp((x - lo) / (hi - lo), 0.0, 1.0);
    return u * u * (3 - 2 * u);
}
inline double noise(double x, double y) {
    double i = std::floor(x), j = std::floor(y);
    double u = smooth(0, 1, x - i), v = smooth(0, 1, y - j);
    uint32_t n = uint32_t(int64_t(i)) + 4099u * uint32_t(int64_t(j));
    double a = random_cell(n) * (1 - u) + random_cell(n + 1) * u;
    double b = random_cell(n + 4099) * (1 - u) + random_cell(n + 4100) * u;
    return a * (1 - v) + b * v;
}
} // namespace rock

inline V geology(const Material& m, V p) {
    using namespace rock;
    double a = (p.x + p.z * 0.43) * m.surface.w;
    double b = (p.y + p.x * 0.074 - p.z * 0.21) * m.surface.w;
    double base = noise(a * 1.64, b * 1.13);
    double detail = noise(a * 6.1 + base, b * 9.44);
    double grain = noise(29 * a + detail, 36 * b);
    double grit = noise(129 * a, 132 * b);
    double value;
    if (m.surface.z == 5) {
        value = smooth(0.22, 0.88, base * 0.34 + detail * 0.33 + grain * 0.19 + grit * 0.25);
    } else {
        double h = 1.97 * b + 0.64 * base + 0.18 * detail + 0.06 * grain;
        h -= std::floor(h);
        double line = 1 - smooth(0, 0.11, std::min(h, 1 - h));
        double wash = noise(4.8 * a, 0.73 * b + 0.2 * detail);
        value = std::clamp(0.34 * base + 0.24 * detail + 0.24 * grain + 0.18 * grit + 0.25 * wash -
                               0.15 + 0.36 * line * smooth(0.1, 0.74, detail), 0.0, 1.0);
    }
    return mix(xyz(m.color), xyz(m.pattern), value * m.pattern.w);
}
} // namespace tenon
#endif
