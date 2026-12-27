#include "../../rays.h"
#include "../vector.hpp"
#include "parallel.hpp"
#include <cstdlib>

using namespace tenon;

extern "C" void tenon_rays_photo(int64_t id) {
    Frame* f = rt_frame(id);
    if (f && f->pixels && !f->completed)
        f->scene.options |= 16u;
}

static double luminance(V c) {
    return dot(c, {0.2126, 0.7152, 0.0722});
}

static V modulation(const Pixel& p) {
    // Keep black materials finite. A partial demodulation also leaves
    // untinted specular highlights on dark textured objects.
    return V{0.12, 0.12, 0.12} + xyz(p.albedo_distance) * 0.88;
}

// Condition the linear signal before the first wavelet pass. Use the local
// upper quartile on the same surface instead of a fixed radiance ceiling.
static V condition(const Frame& f, int x, int y, int w, int h) {
    const Pixel& a = f.pixels[y * w + x];
    const double z = a.color_depth.w;
    V c = xyz(a.color_depth);
    if (z <= 0)
        return c;
    int count = 0;
    double values[24];
    for (int j = std::max(0, y - 2); j <= std::min(h - 1, y + 2); ++j) {
        for (int i = std::max(0, x - 2); i <= std::min(w - 1, x + 2); ++i) {
            const Pixel& b = f.pixels[j * w + i];
            if (&a == &b || b.motion_id.z != a.motion_id.z ||
                std::abs(z - b.color_depth.w) > 0.04 * z + 0.005 ||
                dot(xyz(a.normal_roughness), xyz(b.normal_roughness)) < 0.70)
                continue;
            values[count++] = luminance(xyz(b.color_depth));
        }
    }
    if (count >= 6) {
        const int k = 3 * count / 4;
        std::nth_element(values, values + k, values + count);
        const double limit = 2.0 * values[k] + 0.025;
        const double y0 = luminance(c);
        if (y0 > limit)
            c = c * (limit / y0);
    }
    const V m = modulation(a);
    return {c.x / m.x, c.y / m.y, c.z / m.z};
}

static V sample(const Frame& f, int i, int step) {
    return xyz(step == 2 ? f.pixels[i].color_depth : f.cpu_filter[i]);
}

static V wavelet(const Frame& f, int x, int y, int w, int h, int step, double sigma) {
    const double kernel[5] = {1, 4, 6, 4, 1};
    const int i = y * w + x;
    const Pixel& a = f.pixels[i];
    const V center = sample(f, i, step);
    const double z = a.color_depth.w;
    if (z <= 0)
        return center;
    const V n = xyz(a.normal_roughness);
    const double y0 = luminance(center);
    const double depth = 1.0 / (0.001 + z * (0.004 + 3.0 * step / h));
    const double contrast = step / (sigma * (0.65 + a.normal_roughness.w * 0.6));
    V sum = center * 36.0;
    double total = 36.0;
    for (int j = -2; j <= 2; ++j) {
        int row = y + j * step;
        if (row < 0 || row >= h)
            continue;
        for (int k = -2; k <= 2; ++k) {
            int col = x + k * step;
            if (col < 0 || col >= w || (!k && !j))
                continue;
            const int id = row * w + col;
            const Pixel& b = f.pixels[id];
            if (a.motion_id.z != b.motion_id.z)
                continue;
            const double dz = (z - b.color_depth.w) * depth;
            const double dn = std::max(0.0, 1.0 - dot(n, xyz(b.normal_roughness)));
            if (std::abs(dz) > 3 || dn > 0.45)
                continue;
            const V color = sample(f, id, step);
            const double y1 = luminance(color);
            const double dy = (y0 - y1) * contrast / (0.07 + y0 + y1);
            const double weight =
                kernel[k + 2] * kernel[j + 2] * std::exp(-dz * dz - dn * (9 + 3 * step) - dy * dy);
            total += weight;
            sum = sum + color * weight;
        }
    }
    V result = sum * (1.0 / total);
    return step == 4 ? result * modulation(a) : result;
}

// Ping-pong just the RGB channels. The center-ray AOVs and temporal history
// stay immutable, including when the source is a tiled Vulkan readback.
extern "C" int32_t tenon_rays_atrous(int64_t id) {
    Frame* f = rt_frame(id);
    if (!f || f->completed || !f->pixels || !f->pixel_count || f->resolved_width)
        return 0;
    if (!f->cpu_filter)
        f->cpu_filter = static_cast<Vec4*>(std::malloc(f->pixel_count * sizeof(Vec4)));
    if (!f->cpu_filter)
        return 0;
    const int w = f->scene.width, h = f->scene.height;
    const double spp = f->scene.samples * f->scene.aa * f->scene.aa;
    const double sigma = std::clamp(2.2 / std::sqrt(spp), 0.10, 1.15);
    if (!rows(h, [&](int y) {
            for (int x = 0; x < w; ++x)
                f->cpu_filter[y * w + x] = condition(*f, x, y, w, h).vec();
        }))
        return 0;
    for (int step : {1, 2, 4}) {
        if (!rows(h, [&](int y) {
                for (int x = 0; x < w; ++x) {
                    int i = y * w + x;
                    V color = wavelet(*f, x, y, w, h, step, sigma);
                    Vec4& dst = step == 2 ? f->cpu_filter[i] : f->pixels[i].color_depth;
                    dst.x = float(color.x);
                    dst.y = float(color.y);
                    dst.z = float(color.z);
                }
            }))
            return 0;
    }
    return 1;
}
