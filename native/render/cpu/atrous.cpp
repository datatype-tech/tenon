#include "../../rays.h"
#include "../vector.hpp"
#include "parallel.hpp"
#include "noise.hpp"
#include <memory>
#include <new>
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

/** Condition the linear signal before the first wavelet pass. Use the local
 * upper quartile on the same surface instead of a fixed radiance ceiling. */
static Vec4 condition(const Frame& f, int x, int y, int w, int h, const Aperture& lens,
                      uint8_t* errors) {
    const Pixel& a = f.pixels[y * w + x];
    const double z = a.color_depth.w;
    V c = xyz(a.color_depth);
    double blur = lens.blur(z);
    const double y0 = luminance(c);
    const double error = errors ? uncertainty(f.variance[y * w + x], y0) : 0;
    if (errors)
        errors[y * w + x] = uint8_t(error * 255 + 0.5);
    if (z <= 0 && !blur)
        return c.vec();
    Highlights lights;
    bool edge = false;
    double adjacent = 0;
    int count = 0;
    double values[24];
    for (int j = std::max(0, y - 2); j <= std::min(h - 1, y + 2); ++j) {
        for (int i = std::max(0, x - 2); i <= std::min(w - 1, x + 2); ++i) {
            const Pixel& b = f.pixels[j * w + i];
            if (&a == &b)
                continue;
            /** A pixel on a focused silhouette can contain both objects.
             * A dark center hit must not clip subpixel coverage of a light one. */
            if (b.motion_id.z != a.motion_id.z && std::abs(x - i) + std::abs(y - j) == 1) {
                edge = true;
                adjacent = std::max(adjacent, luminance(xyz(b.color_depth)));
            }
            bool surface = b.motion_id.z == a.motion_id.z &&
                           std::abs(z - b.color_depth.w) <= 0.04 * z + 0.005 &&
                           dot(xyz(a.normal_roughness), xyz(b.normal_roughness)) >= 0.70;
            if (!surface && (blur < 0.6 || lens.blur(b.color_depth.w) < 0.6))
                continue;
            const double y1 = luminance(xyz(b.color_depth));
            values[count++] = y1;
            if (errors && std::abs(i - x) <= 1 && std::abs(j - y) <= 1)
                lights.observe(y1);
        }
    }
    if (count >= 4) {
        const int k = 3 * count / 4;
        std::nth_element(values, values + k, values + count);
        const double side = adjacent * (1 - blur);
        if (errors)
            c = c * lights.gain(y0, values[k], side, error, gloss(a, blur));
        else {
            const double limit = std::max(1.85 * values[k] + 0.018, side);
            if (y0 > limit)
                c = c * (limit / y0);
        }
    }
    const V m = modulation(a, blur);
    return V{c.x / m.x, c.y / m.y, c.z / m.z}.vec(float(edge ? -1.0 - blur : blur));
}

static V sample(const Frame& f, int i, int step) {
    return xyz(step == 2 ? f.pixels[i].color_depth : f.cpu_filter[i]);
}

static V wavelet(const Frame& f, int x, int y, int w, int h, int step, double sigma,
                 const uint8_t* errors) {
    const double kernel[5] = {1, 4, 6, 4, 1};
    const int i = y * w + x;
    const Pixel& a = f.pixels[i];
    const V center = sample(f, i, step);
    const double z = a.color_depth.w;
    const float tag = f.cpu_filter[i].w;
    const double blur = tag < 0 ? -1.0 - tag : tag;
    if (z <= 0 && !blur)
        return center;
    const V n = xyz(a.normal_roughness);
    const double y0 = luminance(center);
    const double depth = 1.0 / (0.001 + z * (0.004 + 3.0 * step / h));
    const RangeKernel range(a, i, errors, step, sigma, blur, y0);
    double total = range.confidence * (36.0 + (tag < 0 ? 324 * (1 - blur) : 0.0));
    V sum = center * total;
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
            const float info = f.cpu_filter[id].w;
            const double other = info < 0 ? -1.0 - info : info;
            const double soft = std::min(blur, other);
            const bool same = a.motion_id.z == b.motion_id.z;
            if (!same && !soft)
                continue;
            const double dz = (z - b.color_depth.w) * depth;
            const double dn = std::max(0.0, 1.0 - dot(n, xyz(b.normal_roughness)));
            /** In focus there is a single exponential for geometry and light. */
            const bool valid = same && std::abs(dz) <= 3 && dn <= 0.45;
            const double penalty = dz * dz + dn * (9 + 3 * step);
            double trust = 1;
            if (soft > 0) {
                trust = soft / (step * step);
                if (valid && soft < 1)
                    trust += (1 - soft) * std::exp(-penalty);
            } else if (!valid || penalty > 11.52)
                continue;
            if (info < 0 && tag >= 0)
                trust *= 0.2 + 0.8 * other;
            if (trust < 1e-5)
                continue;
            V color = sample(f, id, step);
            /** Express the neighbor in the center's units when their blur
             * radii differ. Mixing unrelated modulation gains draws seams. */
            if (other != blur) {
                V m = modulation(a, blur);
                V rgb = color * modulation(b, other);
                color = {rgb.x / m.x, rgb.y / m.y, rgb.z / m.z};
            }
            const double y1 = luminance(color);
            const double dy = range.distance(id, y0, y1);
            const double weight = kernel[k + 2] * kernel[j + 2] * trust *
                                  std::exp(-dy * dy - (soft > 0 ? 0 : penalty));
            total += weight;
            sum = sum + color * weight;
        }
    }
    V result = sum * (1.0 / total);
    return step == 4 ? result * modulation(a, blur) : result;
}

/** Ping-pong just the RGB channels. The center-ray AOVs and temporal history
 * stay immutable, including when the source is a tiled Vulkan readback. */
extern "C" int32_t tenon_rays_atrous(int64_t id) {
    Frame* f = rt_frame(id);
    if (!f || f->completed || !f->pixels || !f->pixel_count || f->resolved_width)
        return 0;
    f->hdr_changed = true;
    f->filter_matches = false;
    if (!f->cpu_filter)
        f->cpu_filter = static_cast<Vec4*>(std::malloc(f->pixel_count * sizeof(Vec4)));
    if (!f->cpu_filter)
        return 0;
    const int w = f->scene.width, h = f->scene.height;
    const Aperture lens(f->scene);
    std::unique_ptr<uint8_t[]> errors;
    if ((f->scene.options & FILM_VARIANCE) && f->variance) {
        errors.reset(new (std::nothrow) uint8_t[f->pixel_count]);
        if (!errors)
            return 0;
    }
    const double spp = f->scene.samples * f->scene.aa * f->scene.aa;
    const double sigma = std::clamp(2.2 / std::sqrt(spp), 0.10, 1.15);
    if (!rows(h, [&](int y) {
            for (int x = 0; x < w; ++x)
                f->cpu_filter[y * w + x] = condition(*f, x, y, w, h, lens, errors.get());
        }))
        return 0;
    for (int step : {1, 2, 4}) {
        if (!rows(h, [&](int y) {
                for (int x = 0; x < w; ++x) {
                    int i = y * w + x;
                    V color = wavelet(*f, x, y, w, h, step, sigma, errors.get());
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
