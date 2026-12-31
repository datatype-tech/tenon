#include "../../rays.h"
#include "../vector.hpp"
#include "parallel.hpp"
#include <cstdlib>
#include <vector>

using namespace tenon;

namespace {
constexpr int tile = 16;
struct Path {
    double x = 0, y = 0, radius = 0;
    double depth = 0;
};

struct Shutter {
    int w, h;
    double fraction, limit;
    const Pixel* image;

    /** The vector goes from now to the previous frame in internal pixel units.
     * Place the exposure symmetrically about the current instant. */
    Path path(const Pixel& p) const {
        Vec4 v = p.motion_id;
        if (v.w <= 0 || p.color_depth.w <= 0)
            return {};
        double x = fraction * v.x, y = fraction * v.y;
        double radius = std::sqrt(x * x + y * y);
        if (!(radius > .125 && std::isfinite(radius)))
            return {};
        double size = std::min(radius, limit);
        return {x * size / radius, y * size / radius, size, p.color_depth.w};
    }

    /** Cover only the shutter interval. A static occluder in front of the
     * center ray cannot be dragged along by the background's velocity. */
    V gather(int x, int y, const Pixel& center, Path axis) const {
        V color = xyz(center.color_depth);
        if (!axis.radius)
            return color;
        int taps = int(std::ceil(axis.radius));
        V sum = color;
        double weight = 1;
        for (int k = -taps; k <= taps; ++k) {
            if (!k)
                continue;
            double t = k / (taps + .5);
            double px = std::clamp(x + t * axis.x, 0.0, double(w - 1));
            double py = std::clamp(y + t * axis.y, 0.0, double(h - 1));
            int u = int(px), v = int(py);
            for (int j = 0; j < 2; ++j) {
                double fy = j ? py - v : 1 - (py - v);
                if (!fy)
                    continue;
                for (int i = 0; i < 2; ++i) {
                    double a = fy * (i ? px - u : 1 - (px - u));
                    if (!a)
                        continue;
                    const auto& q = image[(v + j) * w + u + i];
                    const Vec4 c = q.color_depth;
                    if (q.motion_id.z != center.motion_id.z && c.w > 0 && c.w < axis.depth * .99)
                        continue;
                    sum = sum + xyz(c) * a;
                    weight += a;
                }
            }
        }
        return sum * (1 / weight);
    }

    /** Reconstruct trails over visible background without a global scatter or
     * concurrent pixel writes. The tile supplies only a search direction.
     * Each foreground sample has to reach this pixel on its own trajectory. */
    V cover(int x, int y, const Pixel& center, Path axis, V behind) const {
        const double depth = center.color_depth.w > 0 ? center.color_depth.w : 1e30;
        if (axis.radius < .5 || axis.depth >= depth * .99)
            return behind;
        const int steps = int(std::ceil(axis.radius));
        double total = 0;
        V sum{};
        for (int k = -steps; k <= steps; ++k) {
            if (!k)
                continue;
            const double t = k / (steps + .5);
            const int dx = int(std::round(t * axis.x)), dy = int(std::round(t * axis.y));
            if (unsigned(x + dx) >= unsigned(w) || unsigned(y + dy) >= unsigned(h))
                continue;
            const Pixel& q = image[(y + dy) * w + x + dx];
            if (q.motion_id.z == center.motion_id.z || q.color_depth.w >= depth * .99)
                continue;
            const Path v = path(q);
            if (v.radius < .5)
                continue;
            const double across = std::abs(dx * v.y - dy * v.x) / v.radius;
            const double along = std::abs(dx * v.x + dy * v.y) / v.radius;
            const double a = std::clamp(1.25 - across, 0.0, 1.0) *
                             std::clamp(v.radius + .5 - along, 0.0, 1.0) * axis.radius /
                             (v.radius * (steps * 2 + 1));
            sum = sum + xyz(q.color_depth) * a;
            total += a;
        }
        return total > 1 ? sum * (1 / total) : sum + behind * (1 - total);
    }
};
} /** namespace */

extern "C" int32_t tenon_rays_shutter(int64_t id, double degrees) {
    Frame* f = rt_frame(id);
    if (!f || f->completed || !f->pixels || !(degrees >= 0 && degrees <= 360))
        return 0;
    if (!degrees || !f->scene.history)
        return 1;
    const int w = int(f->scene.width), h = int(f->scene.height);
    const Shutter lens{w, h, degrees / 720.0, double(tile), f->pixels};
    const int cols = (w + tile - 1) / tile, lines = (h + tile - 1) / tile;
    std::vector<Path> fastest;
    try {
        fastest.resize(cols * lines);
    } catch (...) {
        return 0;
    }
    for (int y = 0; y < h; ++y)
        for (int x = 0; x < w; ++x) {
            auto& best = fastest[(y / tile) * cols + x / tile];
            const Path v = lens.path(f->pixels[y * w + x]);
            if (v.radius > best.radius)
                best = v;
        }
    f->filter_matches = false;
    if (!f->cpu_filter)
        f->cpu_filter = static_cast<Vec4*>(std::malloc(f->pixel_count * sizeof(Vec4)));
    if (!f->cpu_filter)
        return 0;
    if (!rows(h, [&](int y) {
            Path neighbor;
            for (int x = 0; x < w; ++x) {
                if (x % tile == 0) {
                    neighbor = {};
                    for (int j = std::max(0, y / tile - 1); j <= std::min(lines - 1, y / tile + 1);
                         ++j) {
                        for (int i = std::max(0, x / tile - 1);
                             i <= std::min(cols - 1, x / tile + 1); ++i) {
                            const Path v = fastest[j * cols + i];
                            if (v.radius > neighbor.radius)
                                neighbor = v;
                        }
                    }
                }
                const Pixel& p = f->pixels[y * w + x];
                V color = lens.gather(x, y, p, lens.path(p));
                color = lens.cover(x, y, p, neighbor, color);
                f->cpu_filter[y * w + x] = color.vec(p.color_depth.w);
            }
        }))
        return 0;
    return tenon_rays_resolve(id);
}
