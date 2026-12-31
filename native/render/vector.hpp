#ifndef TENON_RENDER_VECTOR_HPP
#define TENON_RENDER_VECTOR_HPP
#include <algorithm>
#include <cmath>
extern "C" {
#include "scene.h"
}
namespace tenon {
struct V {
    double x, y, z;
    V operator+(V b) const {
        return {x + b.x, y + b.y, z + b.z};
    }
    V operator-(V b) const {
        return {x - b.x, y - b.y, z - b.z};
    }
    V operator*(V b) const {
        return {x * b.x, y * b.y, z * b.z};
    }
    V operator*(double b) const {
        return {x * b, y * b, z * b};
    }
    Vec4 vec(float w = 0) const {
        return {float(x), float(y), float(z), w};
    }
};

inline V xyz(Vec4 v) {
    return {v.x, v.y, v.z};
}
inline double dot(V a, V b) {
    return a.x * b.x + a.y * b.y + a.z * b.z;
}
inline V cross(V a, V b) {
    return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x};
}
inline V unit(V a) {
    double n = dot(a, a);
    return n > 1e-24 ? a * (1.0 / std::sqrt(n)) : V{};
}
inline V mix(V a, V b, double t) {
    return a + (b - a) * t;
}
inline V limit(V a, double hi) {
    return {std::min(hi, a.x), std::min(hi, a.y), std::min(hi, a.z)};
}

} /** namespace tenon */
#endif
