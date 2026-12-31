#include "../../screen.h"
#include "parallel.hpp"
#include "../../filmic.h"
#include <algorithm>
#include <cmath>
extern "C" {
#include "../scene.h"
}

static uint8_t encode(double v, int tone) {
    double x = std::max(0.0, v);
    if (tone == 1)
        x = x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14);
    if (tone == 2)
        x = x / (1 + x);
    if (x >= 1.0)
        return 255;
    double srgb = x <= 0.0031308 ? 12.92 * x : 1.055 * std::pow(x, 1.0 / 2.4) - 0.055;
    return uint8_t(srgb * 255.0 + 0.5);
}

extern "C" int32_t tenon_screen_color(int64_t id) {
    Frame* f = rt_frame(id);
    if (!f || !f->completed || !f->display || f->display_ready || f->written ||
        (f->display_pass != 0 && f->display_pass != 4))
        return 0;
    const bool albedo = f->display_pass == 4;
    const int tone = albedo ? 0 : f->display_tone;
    const double gain = albedo ? 1.0 : std::pow(2.0, f->display_exposure);
    const unsigned w = image_width(f, f->display_pass), h = image_height(f, f->display_pass);
    if (f->display_count != size_t(w) * h)
        return 0;
    const Vec4* linear = !albedo && f->resolved_width ? rt_resolved(f) : nullptr;
    if (!albedo && f->resolved_width && !linear)
        return 0;
    bool ok = tenon::rows(h, [&](unsigned y) {
        uint8_t* out = f->display + 3 * y * w;
        for (unsigned x = 0; x < w; x++) {
            size_t i = y * w + x;
            Vec4 p = albedo              ? f->pixels[i].albedo_distance
                     : linear           ? linear[i]
                                         : f->pixels[i].color_depth;
            double r = p.x * gain, g = p.y * gain, b = p.z * gain;
            if (tone == 3)
                tenon_filmic(&r, &g, &b);
            *out++ = encode(r, tone);
            *out++ = encode(g, tone);
            *out++ = encode(b, tone);
        }
    });
    if (ok)
        f->written = f->display_count;
    return ok;
}
