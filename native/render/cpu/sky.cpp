#include "sky.hpp"
#include "parallel.hpp"
#include "light.hpp"
#include "../../shaft.h"
#include <optional>

extern "C" int cpu_prepare_scene(Frame* f);
using namespace tenon;
using namespace tenon::outdoors;

static double density(double u, double v) {
    double shade = 0, gain = 0.55;
    for (int i = 0; i < 5; ++i) {
        shade += noise(u, v) * gain;
        const double x = u * 1.68 + 1.24 * v + 23.1;
        v = v * 1.68 - 1.24 * u - 43.1;
        u = x;
        gain *= 0.5;
    }
    return shade;
}

V Sky::clouds(V d, V color) const {
    if (w.cover <= 0 || d.y <= 0.007)
        return color;
    const double f = 0.92 / (d.y + 0.074);
    double u = d.x * f + w.time * w.speed * 0.006;
    double v = d.z * f * 1.32 + w.time * 0.011;
    double q = density(u, v);
    double mask = smooth(0.71 - 0.44 * w.cover, 0.9 - 0.44 * w.cover, q) * smooth(0.01, 0.135, d.y);
    if (mask < 0.002)
        return color;
    double shadow = density(u + 0.097 * sun.x, v + 0.097 * sun.z);
    double edge = std::clamp((q - shadow) * 4 + 0.26, 0.0, 1.0);
    double silver = std::pow(std::max(0.0, dot(d, sun)), 9.0) * (0.58 + edge);
    V lit = mist * 0.74 + light * (0.44 + silver);
    V dark = haze * (0.44 + 0.36 * (1 - q));
    V cloud = mix(dark, lit, edge * (1 - 0.64 * w.cover));
    return mix(color, cloud + mist * (w.flash * 0.65), mask * 0.96);
}

/** Single scattering with a shadow ray toward the lamp at each sample.
 * Coordinate transforms and the material light use the same resolved slot. */
static V beam(const Lighting& lighting, const Light& l, V eye, V d, double near, double far,
              const Climate& w) {
    const V offset = eye - xyz(l.position);
    const V axis = xyz(l.direction);
    const double b = dot(offset, d), q = dot(offset, offset);
    const double h = dot(offset, axis), v = dot(d, axis);
    const double range2 = double(l.energy.w) * l.energy.w;
    const double outer = l.position.w == 2 ? l.cone.y : 0;
    constexpr int steps = 6;
    Shaft s;
    if (!tenon_beam_clip(&s, b, q, h, v, range2, outer, l.direction.w, near, far, steps))
        return {};
    double sum = 0;
    for (int i = 0; i < steps; ++i) {
        double at, distance;
        const double intensity = tenon_beam_sample(&s, i, b, q, h, v, range2, l.cone.x, outer,
                                                   w.density, w.fog_start, &at, &distance);
        if (intensity <= 0)
            continue;
        if (distance > 0.005 && lighting.blocked(eye + d * at, (offset + d * at) * (-1 / distance),
                                                 float(distance - 0.002)))
            continue;
        sum += intensity;
    }
    return xyz(l.energy) * (sum * l.cone.z);
}

extern "C" int run_weather(Frame* frame) {
    const Scene& scene = frame->scene;
    if (!frame->climate.active)
        return 1;
    Sky sky(frame->climate);
    unsigned slots[MAX_LIGHTS], count = 0;
    for (unsigned i = 0; i < scene.light_count; ++i)
        if (scene.lights[i].cone.z > 0)
            slots[count++] = i;
    std::optional<Lighting> lighting;
    if (count) {
        if (!cpu_prepare_scene(frame))
            return 0;
        lighting.emplace(*frame);
    }
    const Camera& c = scene.current;
    const V forward = xyz(c.forward);
    return rows(scene.height, [&](unsigned y) {
        Pixel* row = frame->pixels + y * scene.width;
        const V origin = forward + xyz(c.up) * (1 - (2 * y + 1.0) / scene.height);
        for (unsigned x = 0; x < scene.width; ++x) {
            auto& v = row[x].color_depth;
            V d = c.origin.w ? forward
                             : unit(origin + xyz(c.right) * ((2 * x + 1.0) / scene.width - 1.0));
            V rgb;
            if (v.w <= 0)
                rgb = sky.clouds(d, sky.sky(d, true));
            else {
                double distance = v.w / std::max(0.01, dot(d, forward));
                double fog =
                    1.0 - std::exp(-sky.w.density * std::max(0.0, distance - sky.w.fog_start));
                rgb = mix(xyz(v) * sky.grade, sky.fog(d), fog);
            }
            if (count) {
                V eye = xyz(c.origin);
                if (c.origin.w)
                    eye = eye + (origin - forward) +
                          xyz(c.right) * ((2 * x + 1.0) / scene.width - 1.0);
                const double limit =
                    v.w > 0 ? std::min(double(c.lens.w), v.w / std::max(0.001, dot(d, forward)))
                            : c.lens.w;
                for (unsigned i = 0; i < count; ++i)
                    rgb = rgb +
                          beam(*lighting, scene.lights[slots[i]], eye, d, c.lens.z, limit, sky.w);
            }
            v = rgb.vec(v.w);
        }
    });
}
