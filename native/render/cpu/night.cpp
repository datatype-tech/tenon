#include "parallel.hpp"
#include "sky.hpp"
#include "../../grade.h"
#include <vector>
using namespace tenon;
using tenon::outdoors::uniform;
using tenon::rock::smooth;

namespace {
double field(double x, double y) {
    double i = std::floor(x), j = std::floor(y);
    uint32_t k = uint32_t(int64_t(i)) + uint32_t(int64_t(j)) * 17401u;
    double u = smooth(0, 1, x - i), v = smooth(0, 1, y - j);
    double a = uniform(k), b = uniform(k + 17401u);
    a += (uniform(k + 1u) - a) * u;
    b += (uniform(k + 17402u) - b) * u;
    return a + (b - a) * v;
}

/** Same moon, stars, cloud field and falloff as engine/render/atmosphere.bid.
 * Keep linear floating point radiance until the main display transform. */
struct Night {
    V top, mist, bottom, moon;
    double cx, cy, start, extinction, radius, wind, offset, strength;
    V sky(double u, double v, double step, V fog) const {
        double du = u - cx, dv = v - cy;
        double d = std::sqrt(du * du + dv * dv);
        double disc = 1 - smooth(radius - step * 0.6, radius + step * 0.6, d);
        double cloud = field(u * 3.8 + wind, v * 29) + 0.43 * field(u * 11 + wind, v * 55 + 0.4);
        double cover = smooth(0.68, 1.16, cloud) * smooth(0.07, 0.39, v);
        double bright = 0.034 * std::exp(-4.7 * d) + 0.155 * std::exp(-std::abs(d - radius) * 32);
        if (disc > 0)
            bright += disc * (0.88 + 0.18 * field(du * 62, dv * 56));
        double i = std::floor(u * 24), j = std::floor(v * 24);
        uint32_t cell = uint32_t(int64_t(i)) + uint32_t(int64_t(j)) * 35467u;
        if (v < 0.32 && uniform(cell + 117u) > 0.8) {
            double sx = (u * 24 - i - uniform(cell)) / 24;
            double sy = (v * 24 - j - uniform(cell + 7123u)) / 24;
            double r = std::max(0.0016, step * 0.61);
            bright += 0.13 * std::exp(-(sx * sx + sy * sy) / (r * r)) * (1 - smooth(0.11, 0.32, v));
        }
        return mix(fog + moon * bright, mist * 0.62 + moon * 0.054, cover * 0.8);
    }

    void shade(Pixel* row, int width, int height, int y) const {
        double step = 1.0 / height, v = (y + 0.5) * step;
        V fog = mix(mix(top, mist, smooth(0, 0.47, v)), bottom, smooth(0.49, 0.96, v));
        double dy = v - 0.5;
        for (int x = 0; x < width; ++x) {
            auto& p = row[x].color_depth;
            V light = xyz(p);
            double u = (x + 0.5 - width * 0.5) * step;
            if (!p.w)
                light = light + sky(u + offset, v, step, fog);
            else if (p.w > start) {
                double trans = std::exp(-extinction * (p.w - start));
                light = mix(fog * (0.34 + 0.66 * (1 - trans)), light, trans * trans);
            }
            p = (light * (1 - smooth(0.18, 1.16, u * u + dy * dy) * 0.33)).vec(p.w);
        }
    }
};

int bloom(Frame& image, int width, int height, double strength) {
    int step = std::max(3, height / 68), w = (width + step - 1) / step,
        h = (height + step - 1) / step;
    std::vector<V> halo(w * h), tmp(w * h);
    if (!rows(h, [&](int y) {
            for (int x = 0; x < w; x++) {
                V sum{};
                int end = std::min(height, (y + 1) * step);
                int right = std::min(width, (x + 1) * step);
                for (int b = y * step; b < end; b++)
                    for (int a = x * step; a < right; a++) {
                        V color = xyz(image.pixels[b * width + a].color_depth);
                        double peak = std::max({color.x, color.y, color.z});
                        if (peak > 0.7)
                            sum = sum + color * (std::min(12.0, peak - 0.7) / peak);
                    }
                halo[y * w + x] = sum * (strength / (step * step));
            }
        }))
        return 0;
    auto at = [&](int x, int y) -> V {
        return halo[std::clamp(y, 0, h - 1) * w + std::clamp(x, 0, w - 1)];
    };
    for (int d = 0; d < 2; ++d) {
        int dx = 1 - d, dy = d;
        for (int y = 0; y < h; ++y)
            for (int x = 0; x < w; ++x)
                tmp[y * w + x] = at(x, y) * 0.375 +
                                 (at(x - dx, y - dy) + at(x + dx, y + dy)) * 0.25 +
                                 (at(x - 2 * dx, y - 2 * dy) + at(x + 2 * dx, y + 2 * dy)) * 0.0625;
        halo.swap(tmp);
    }
    return rows(height, [&](int y) {
        double v = (y + 0.5) / step - 0.5;
        int j = int(std::floor(v));
        for (int x = 0; x < width; ++x) {
            double u = (x + 0.5) / step - 0.5;
            int i = int(std::floor(u));
            V row = mix(at(i, j), at(i + 1, j), u - i);
            V next = mix(at(i, j + 1), at(i + 1, j + 1), u - i);
            auto& p = image.pixels[y * width + x].color_depth;
            p = (xyz(p) + mix(row, next, v - j)).vec(p.w);
        }
    });
}
} /** namespace */

extern "C" int run_night(Frame* f, const double* p) {
    using tenon::outdoors::vector;
    Night scene{vector(p), vector(p + 3), vector(p + 6), vector(p + 9), p[12], p[13],
                p[14],     p[15],         p[16],         p[17],         p[18], p[19]};
    int w = int(f->scene.width), h = int(f->scene.height);
    if (!rows(h, [&](int y) { scene.shade(f->pixels + w * y, w, h, y); }))
        return 0;
    try {
        return scene.strength <= 0 || bloom(*f, w, h, scene.strength);
    } catch (...) {
        return 0;
    }
}

extern "C" int run_grade(Frame* f, const TenonGrade* grade) {
    int w = int(f->scene.width), h = int(f->scene.height);
    try {
        if (grade->bloom > 0 && !bloom(*f, w, h, grade->bloom))
            return 0;
        return rows(h, [&](int y) {
            const double v = (y * 2.0 + 1.0) / h - 1;
            for (int x = 0; x < w; ++x) {
                auto& p = f->pixels[y * w + x].color_depth;
                V c = xyz(p);
                tenon_grade(grade, (x * 2.0 + 1.0) / w - 1, v, &c.x, &c.y, &c.z);
                p = c.vec(p.w);
            }
        });
    } catch (...) {
        return 0;
    }
}
