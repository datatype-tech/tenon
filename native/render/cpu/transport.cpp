#include "radiance.hpp"
#include "../dome.h"

namespace tenon::indirect {
Directions::Directions(int samples) : count(samples) {
    constexpr double angle = 2.399963229728653;
    for (int i = 0; i < count; i++) {
        double y = 1 - 2 * (i + 0.5) / count;
        double r = std::sqrt(1 - y * y);
        primary[i] = {r * std::cos(i * angle), y, r * std::sin(i * angle)};
        /** A second low-discrepancy pair, independent of the latitude. */
        double u = std::fmod((i + 0.5) * 0.7548776662466927, 1.0);
        double phi = 6.283185307179586 * std::fmod((i + 0.5) * 0.5698402909980532, 1.0);
        secondary[i] = {std::sqrt(u) * std::cos(phi), std::sqrt(u) * std::sin(phi),
                        std::sqrt(1 - u)};
    }
}
static V environment(const Lighting& lights, V d) {
    const auto& s = lights.s;
    if (s.dome.image.width)
        return xyz(dome_radiance(&s.dome, lights.pixels, d.vec(), 0));
    return mix(xyz(s.horizon), d.y > 0 ? xyz(s.zenith) : xyz(s.ground),
               std::pow(std::min(1.0, std::abs(d.y)), 0.55));
}
static V transport(const Lighting& lights, V p, V d, V scatter) {
    const Scene& s = lights.s;
    Hit a;
    if (!lights.hit(p, d, 0.0002f, s.current.lens.w, a))
        return environment(lights, d);
    const auto m = lights.surface(a, d);
    V direct = lights.direct(a, d, m);
    /** The secondary direction is cosine distributed, so the Lambertian
     * cosine and PDF cancel. Exclude transmission and metallic reflection. */
    double diffuse = (1 - m.metal) * (1 - s.materials[a.material].surface.x) * m.occlusion;
    if (diffuse < 0.001 || dot(m.base, m.base) < 1e-8)
        return direct;
    V tangent = unit(cross(std::abs(a.n.y) > 0.95 ? V{1, 0, 0} : V{0, 1, 0}, a.n));
    V incident = tangent * scatter.x + cross(a.n, tangent) * scatter.y + a.n * scatter.z;
    V start = a.p + a.n * 0.00045;
    Hit b;
    V second = lights.hit(start, incident, 0.0002f, s.current.lens.w, b)
                   ? lights.direct(b, incident)
                   : environment(lights, incident);
    return direct + limit(second, 24.0) * limit(m.base, 1.0) * (0.96 * diffuse);
}
void Directions::fill(const Lighting& lights, V origin, Cell& dst) const {
    double weights[6]{};
    V sums[6]{};
    for (int i = 0; i < count; i++) {
        V d = primary[i];
        V c = limit(transport(lights, origin, d, secondary[i]), 32.0);
        double w[3] = {d.x, d.y, d.z};
        for (int j = 0; j < 3; j++) {
            int k = 2 * j + (w[j] < 0);
            weights[k] += std::abs(w[j]);
            sums[k] = sums[k] + c * std::abs(w[j]);
        }
    }
    for (int j = 0; j < 6; j++)
        dst.lobes[j] = sums[j] * (1 / weights[j]);
    dst.ready = true;
}
} /** namespace tenon::indirect */
