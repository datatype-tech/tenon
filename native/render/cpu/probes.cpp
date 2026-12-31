#include "radiance.hpp"
#include <unordered_map>
#include <vector>

extern "C" int cpu_prepare_scene(Frame* f);

using namespace tenon;

namespace {
struct Point {
    V p, n;
    double footprint;
};
struct Probe {
    Point center;
    V incoming;
};

/** One-bounce diffuse gather at a sparse grid of visible surfaces. All
 * secondary queries traverse the full scene, including off-screen objects. */
struct Gather {
    const Frame& frame;
    const Scene& s;
    const Camera& c;
    const Lighting lights;
    const Radiance* volume = nullptr;
    const unsigned spacing, samples, width, height;
    const double pixel;
    std::vector<Probe> probes;
    std::unordered_map<unsigned, unsigned> materials;

    Gather(const Frame& f, unsigned pitch, unsigned rays)
        : frame(f), s(f.scene), c(s.current), lights(f), spacing(pitch), samples(rays),
          width((s.width + pitch - 1) / pitch), height((s.height + pitch - 1) / pitch),
          pixel(2 * std::sqrt(dot(xyz(c.up), xyz(c.up))) / s.height), probes(width * height) {
        unsigned last = 0;
        for (unsigned i = 0; i < frame.triangles; i++) {
            const auto& a = frame.vertices[3 * i];
            unsigned object = unsigned(a.normal.w);
            if (object != last)
                materials[object] = unsigned(a.position.w);
            last = object;
        }
    }

    Point point(unsigned x, unsigned y) const {
        const Pixel& v = frame.pixels[y * s.width + x];
        double depth = v.color_depth.w;
        double size = c.origin.w ? 1.0 : depth;
        double jx = s.jitter.z < 0 ? s.jitter.x : 0, jy = s.jitter.z < 0 ? s.jitter.y : 0;
        V offset = xyz(c.right) * ((2 * x + 1 + 2 * jx) / s.width - 1) +
                   xyz(c.up) * (1 - (2 * y + 1 + 2 * jy) / s.height);
        V pos = xyz(c.origin) + xyz(c.forward) * depth + offset * size;
        V n = unit(xyz(v.normal_roughness));
        if (dot(n, c.origin.w ? xyz(c.forward) : pos - xyz(c.origin)) > 0)
            n = n * (-1);
        return {pos, n, depth > 0 ? pixel * size : 0.0};
    }

    V trace(V origin, V dir) const {
        Hit hit;
        if (lights.hit(origin, dir, 0.0002f, c.lens.w, hit))
            return limit(lights.direct(hit, dir), 32.0);
        return mix(xyz(s.horizon), dir.y > 0 ? xyz(s.zenith) : xyz(s.ground),
                   std::pow(std::min(1.0, std::abs(dir.y)), 0.55));
    }

    V irradiance(Point p, unsigned rays) const {
        V n = p.n;
        V tangent = unit(cross(std::abs(n.y) > 0.95 ? V{1, 0, 0} : V{0, 1, 0}, n));
        V bitangent = cross(n, tangent);
        V origin = p.p + n * std::max(0.0004, 0.025 * p.footprint);
        V sum{};
        /** A fixed cosine-weighted Fibonacci hemisphere prevents frame-to-frame sparkle. */
        for (unsigned k = 0; k < rays; ++k) {
            double q = (k + 0.5) / rays, r = std::sqrt(q), phi = k * 2.399963229728653;
            V d = tangent * (r * std::cos(phi)) + bitangent * (r * std::sin(phi)) +
                  n * std::sqrt(1 - q);
            sum = sum + trace(origin, d);
        }
        return sum * (1.0 / rays);
    }

    void probe_row(unsigned y) {
        for (unsigned x = 0; x < width; ++x) {
            auto& probe = probes[y * width + x];
            probe.center = point(std::min(s.width - 1, x * spacing + spacing / 2),
                                 std::min(s.height - 1, y * spacing + spacing / 2));
            if (probe.center.footprint &&
                (!volume ||
                 !volume->sample(lights, probe.center.p, probe.center.n, probe.incoming)))
                probe.incoming = irradiance(probe.center, samples);
        }
    }

    V interpolate(Point p, double x, double y) const {
        V sum{};
        double weight = 0;
        double tolerance = 0.0008 + p.footprint * spacing * 0.20;
        int ix = int(std::floor(x)), iy = int(std::floor(y));
        for (int j = iy; j < iy + 2; ++j)
            for (int i = ix; i < ix + 2; ++i) {
                if (unsigned(i) >= width || unsigned(j) >= height)
                    continue;
                const Probe& probe = probes[j * width + i];
                const Point& q = probe.center;
                double cos = dot(q.n, p.n);
                if (!q.footprint || cos < 0.7)
                    continue;
                /** Interpolate only between nearby, co-planar samples. Thin gaps
                 * and opposing faces get their own short gather instead of leaking. */
                double gap = std::abs(dot(p.p - q.p, p.n));
                if (gap > tolerance)
                    continue;
                double w = (1 - std::abs(x - i)) * (1 - std::abs(y - j)) * cos * cos *
                           (1 - gap / tolerance);
                sum = sum + probe.incoming * w;
                weight += w;
            }
        return weight > 0.06 ? sum * (1.0 / weight) : irradiance(p, std::min(6u, samples));
    }

    void shade(unsigned y) const {
        for (unsigned x = 0; x < s.width; ++x) {
            Pixel& v = frame.pixels[y * s.width + x];
            if (v.color_depth.w <= 0)
                continue;
            auto material = materials.find(unsigned(v.motion_id.z));
            if (material == materials.end())
                continue;
            const Material& m = s.materials[material->second];
            const Point p = point(x, y);
            const V base = xyz(v.albedo_distance);
            V color = xyz(v.color_depth);
            double roughness = v.normal_roughness.w;
            double diffuse = (1.0 - m.color.w) * (1.0 - m.surface.x);
            if (diffuse > 0.001) {
                V bounce = interpolate(p, (double(x) - spacing / 2) / spacing,
                                       (double(y) - spacing / 2) / spacing);
                color = color + bounce * base * (0.96 * diffuse);
            }
            /** Trace a visibility ray for the high-frequency specular component. */
            if (roughness < 0.55) {
                V d = c.origin.w ? xyz(c.forward) : unit(p.p - xyz(c.origin));
                double nv = std::clamp(-dot(d, p.n), 0.0, 1.0);
                V reflected = d + p.n * (2 * nv);
                V f0 = mix(V{0.04, 0.04, 0.04}, base, m.color.w);
                V fresnel = mix(f0, V{1, 1, 1}, std::pow(1 - nv, 5));
                V l = trace(p.p + p.n * std::max(0.0004, p.footprint * 0.02), reflected);
                color = color + l * fresnel * ((1 - roughness / 0.55) * (1 - roughness / 0.55));
            }
            v.color_depth = color.vec(v.color_depth.w);
        }
    }
};
} /** namespace */

static int32_t render(int64_t id, int32_t spacing, int32_t samples, bool volume, int budget = 0) {
    Frame* f = rt_frame(id);
    if (!f || !f->pixels || f->completed || !f->pixel_count || !f->triangles || f->scene.bounces ||
        spacing < 4 ||
        spacing > 32 || samples < 4 || samples > 128 || !cpu_prepare_scene(f))
        return 0;
    try {
        f->hdr_changed = true;
        Gather gather(*f, spacing, samples);
        if (volume) {
            if (!f->radiance)
                f->radiance = new Radiance;
            if (!f->radiance->refresh(*f, gather.lights, samples, budget))
                return 0;
            gather.volume = f->radiance;
        }
        return rows(gather.height, [&](unsigned y) { gather.probe_row(y); }) &&
               rows(f->scene.height, [&](unsigned y) { gather.shade(y); });
    } catch (...) {
        return 0;
    }
}

#ifdef TENON_NATIVE_PREVIEW
extern "C" int32_t tenon_rays_probes(int64_t id, int32_t spacing, int32_t samples) {
    return render(id, spacing, samples, false);
}
#endif
extern "C" int32_t tenon_rays_relight(int64_t id, int32_t spacing, int32_t samples,
                                      int32_t budget) {
    return budget >= 0 && budget <= 2 * tenon::indirect::Cascade::total && samples >= 16 &&
           render(id, spacing, samples, true, budget);
}
extern "C" int32_t tenon_rays_radiance(int64_t id, int32_t spacing, int32_t samples) {
    return samples >= 16 && render(id, spacing, samples, true);
}
