#include "preview_glass.hpp"
#include "../dome.h"
#include "../irradiance.h"

using namespace tenon;

static V preview_sky(const Lighting& l, V d) {
    const auto& env = l.s.dome;
    return env.image.width ? xyz(dome_radiance(&env, l.pixels, d.vec(), 0)) : xyz(l.s.horizon);
}

static V ambient(const Lighting& l, V p, V d, V n, const Surface& mat) {
    const auto& env = l.s.dome;
    const auto& volume = l.s.baked;
    const bool probes = l.s.options & 8u;
    if (probes && !env.image.width)
        return {};
    if (!env.image.width && !volume.layout.width)
        return mat.base * (mat.occlusion * (0.092 + 0.041 * n.y));
    const double nv = std::clamp(-dot(n, d), 0.0, 1.0);
    const V f = mix(mat.specular, {1, 1, 1}, std::pow(1 - nv, 5));
    V kd = mat.base * (V{1, 1, 1} - f) * (1 - mat.metal);
    V diffuse{};
    if (!probes) {
        diffuse = env.image.width ? xyz(dome_diffuse(&env, n.vec())) * kd
                                  : mat.base * (0.092 + 0.041 * n.y);
        if (volume.layout.width) {
            Vec4 gi = probe_light(&volume, l.pixels, p.vec(), n.vec());
            diffuse = mix(diffuse, xyz(gi) * kd, gi.w);
        }
    }
    if (!env.image.width)
        return diffuse * mat.occlusion;
    const V r = d + n * (2 * nv);
    V spec = xyz(dome_radiance(&env, l.pixels, r.vec(), mat.rough)) * f * (1 - .48 * mat.rough);
    return (diffuse + spec) * mat.occlusion;
}

// Match the center ray used by the offline renderer and the Vulkan AOVs.
// For a deforming mesh interpolate the previous pose with this hit's barycentrics.
static Vec4 velocity(const Scene& s, const Hit& h, uint32_t x, uint32_t y) {
    if (!s.history)
        return {0, 0, h.id, 0};
    V point = h.p;
    if (s.history == 2) {
        const auto* t = h.triangle;
        point = xyz(t[0].previous) * (1.0 - h.u - h.v) + xyz(t[1].previous) * h.u +
                xyz(t[2].previous) * h.v;
    }
    const Camera& prev = s.previous;
    const V v = point - xyz(prev.origin), right = xyz(prev.right), up = xyz(prev.up);
    const double z = dot(v, xyz(prev.forward));
    const double depth = prev.origin.w ? 1.0 : std::max(z, 1e-5);
    const double u = dot(v, right) / (depth * dot(right, right));
    const double w = dot(v, up) / (depth * dot(up, up));
    return {float((0.5 + u * 0.5) * s.width - (x + 0.5)),
            float((0.5 - w * 0.5) * s.height - (y + 0.5)), h.id, float(z)};
}

// Single-sample preview with alpha compositing. The scene, camera, choreography and
// particles are owned by Bid. Path tracing with full texture filtering stays in Bid.
extern "C" int32_t tenon_rays_preview(int64_t id) {
    Frame* f = rt_frame(id);
    if (!f || f->gpu || f->completed || !f->pixels || !f->triangles || !cpu_scene(f->bvh))
        return 0;
    const Scene& scene = f->scene;
    Camera c = scene.current;
    const bool dielectric = scene.transmissive > 0;
    if (dielectric && !glass::supported(*f))
        return 0;
    if (scene.bounces || scene.samples != 1 || scene.aa != 1 || c.lens.x ||
        scene.jitter.x || scene.jitter.y)
        return 0;
    const Lighting lighting(*f);
    const V eye = xyz(c.origin), forward = xyz(c.forward), right = xyz(c.right);
    const bool ortho = c.origin.w != 0;
    const V step = right * (2.0 / scene.width);
    return rows(scene.height, [&](uint32_t y) {
        V scan = (ortho ? eye : forward) +
                 (xyz(c.up) * (1.0 - (2.0 * y + 1.0) / scene.height) - right);
        Pixel* pixels = f->pixels + y * scene.width;
        for (uint32_t x = 0; x < scene.width; ++x) {
            const V ray = scan + step * (x + 0.5);
            const V origin = ortho ? ray : eye;
            const V d = ortho ? forward : unit(ray);
            Hit h;
            if (!lighting.hit(origin, d, c.lens.z, c.lens.w, h)) {
                const V bg = dielectric ? limit(glass::sky(lighting, d), 64) : preview_sky(lighting, d);
                pixels[x] = {bg.vec(), {}, {}, {}};
                continue;
            }
            const Surface m = lighting.surface(h, d);
            V light = dielectric ? glass::preview(lighting, h, m, d, y * scene.width + x)
                                 : lighting.direct(h, d, m) + ambient(lighting, h.p, d, h.n, m);
            if (f->blended) {
                // The first visible layer owns depth, normals and object ID.
                float a = lighting.alpha(h);
                double transmission = 1 - a;
                light = light * a;
                float t = h.t;
                for (int layer = 1; layer <= 16 && transmission >= .0001; ++layer) {
                    Hit behind;
                    t += std::max(.00001f, t * 1e-6f);
                    if (t >= c.lens.w || !lighting.hit(origin, d, t, c.lens.w, behind)) {
                        light = light + preview_sky(lighting, d) * transmission;
                        break;
                    }
                    Surface mat = lighting.surface(behind, d);
                    V lit = lighting.direct(behind, d, mat) +
                            ambient(lighting, behind.p, d, behind.n, mat);
                    a = layer == 16 ? 1 : lighting.alpha(behind);
                    light = light + lit * (transmission * a);
                    transmission *= 1 - a;
                    t = behind.t;
                }
            }
            pixels[x] = {light.vec(float(dot(d, forward) * h.t)),
                         h.n.vec(m.rough),
                         m.base.vec(),
                         velocity(scene, h, x, y)};
        }
    });
}

// HDR preview only. Offline shots sample the physical aperture per path.
extern "C" int run_lens(Frame* f, double power, double inverse) {
    const int w = int(f->scene.width), h = int(f->scene.height);
    const double cap = std::min(14.0, h * 0.022);
    V taps[20];
    for (int i = 0; i < 20; ++i) {
        const double r = std::sqrt((i + 0.5) / 20.0), a = 2.39996323 * i;
        taps[i] = {r * std::cos(a), r * std::sin(a), r};
    }
    auto blur = [=](double z) { return power * ((z > 0 ? 1 / z : 0.0) - inverse); };
    return rows(h, [&](uint32_t y) {
        for (int x = 0; x < w; ++x) {
            const int i = int(y) * w + x;
            Vec4 pixel = f->pixels[i].color_depth;
            const double coc = blur(pixel.w);
            const double radius = std::min(std::abs(coc), cap);
            if (radius <= 0.65) {
                f->cpu_filter[i] = pixel;
                continue;
            }
            const V center = xyz(pixel);
            V sum = center;
            double total = 1;
            for (auto tap : taps) {
                const int u = x + int(std::floor(tap.x * radius + 0.5));
                const int v = int(y) + int(std::floor(tap.y * radius + 0.5));
                if (u < 0 || u >= w || v < 0 || v >= h)
                    continue;
                Vec4 q = f->pixels[v * w + u].color_depth;
                const double other = blur(q.w);
                const double reach = coc > 0 && other < coc ? radius : std::abs(other);
                const double amount = std::clamp(reach - radius * tap.z + 0.65, 0.0, 1.0);
                sum = sum + xyz(q) * amount;
                total += amount;
            }
            const double blend = std::min(1.0, 2 * (radius - 0.65));
            const V result = center * (1 - blend) + sum * (blend / total);
            f->cpu_filter[i] = result.vec(pixel.w);
        }
    });
}

extern "C" int run_reduce(Frame* f, int ratio) {
    const int width = f->resolved_width, stride = f->scene.width;
    if (!rows(f->resolved_height, [&](uint32_t y) {
        for (int x = 0; x < width; ++x) {
            V sum{};
            for (int i = 0; i < ratio; ++i) {
                const Pixel* p = f->pixels + (y * ratio + i) * stride + x * ratio;
                for (int j = 0; j < ratio; ++j)
                    sum = sum + xyz(p[j].color_depth);
            }
            f->resolved[y * width + x] = (sum * (1.0 / (ratio * ratio))).vec(1);
        }
    }))
        return 0;
    f->resolved_written = f->resolved_count;
    return 1;
}
