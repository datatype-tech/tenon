#include "../screen.h"
#include "scene.h"
#include <stdlib.h>
#include "looks.h"

int32_t tenon_screen_effects(int64_t id, int32_t fxaa, int32_t filter, int32_t strength) {
    Frame* f = rt_frame(id);
    if (!f || (unsigned)fxaa > 1 || (unsigned)filter > 7 || (unsigned)strength > 100)
        return 0;
    if (f->display_fxaa != fxaa || f->display_style != filter || f->display_strength != strength)
        f->display_ready = false;
    f->display_fxaa = fxaa;
    f->display_style = filter;
    f->display_strength = strength;
    return 1;
}

bool screen_ready(const Frame* f, int pass, double exposure, int tone) {
    return f && f->completed && f->display_ready && f->display_pass == pass &&
           f->display_exposure == exposure && f->display_tone == tone;
}

int32_t tenon_screen_begin(int64_t id, int32_t width, int32_t height, int32_t pass, double exposure,
                           int32_t tone) {
    Frame* f = rt_frame(id);
    if (!f || !f->completed || image_width(f, pass) != (unsigned)width ||
        image_height(f, pass) != (unsigned)height || pass < 0 || pass > 7 ||
        !(exposure >= -30 && exposure <= 30) || tone < 0 || tone > 3)
        return 0;
    if (screen_ready(f, pass, exposure, tone))
        return 2;
    size_t count = (size_t)width * height;
    if (!f->display || f->display_count != count) {
        uint8_t* p = realloc(f->display, 3 * count);
        if (!p)
            return 0;
        f->display = p;
        f->display_count = count;
    }
    f->display_ready = false;
    f->written = 0;
    f->display_pass = pass;
    f->display_exposure = exposure;
    f->display_tone = tone;
    return f->display != NULL;
}

int32_t tenon_screen_put(int64_t id, int32_t index, int32_t color) {
    Frame* f = rt_frame(id);
    if (!f || !f->display || (unsigned)index >= f->display_count ||
        (!f->display_ready && (unsigned)index != f->written))
        return 0;
    uint8_t* rgb = f->display + index * 3;
    rgb[0] = (uint8_t)((uint32_t)color >> 16);
    rgb[1] = (uint8_t)((uint32_t)color >> 8);
    rgb[2] = (uint8_t)color;
    if (!f->display_ready)
        ++f->written;
    return 1;
}

int32_t tenon_screen_get(int64_t id, int32_t index) {
    Frame* f = rt_frame(id);
    if (!f || !f->display_ready || (unsigned)index >= f->display_count)
        return -1;
    const uint8_t* rgb = f->display + index * 3;
    return (rgb[0] << 16) + (rgb[1] << 8) + rgb[2];
}

int32_t tenon_screen_finish(int64_t id) {
    Frame* f = rt_frame(id);
    if (!f || !f->display || f->written != f->display_count)
        return 0;
    if (!f->display_ready && !f->display_pass &&
        (f->display_fxaa || (f->display_style && f->display_strength))) {
        uint8_t* output = malloc(f->display_count * 3);
        if (!output)
            return 0;
        DisplayPass pass = {
            f->display, output,          image_width(f, 0), image_height(f, 0),
            3,          f->display_fxaa, f->display_style,  .01f * f->display_strength};
        for (int y = 0; y < pass.h; y++)
            display_row(&pass, y);
        free(f->display);
        f->display = output;
    }
    f->display_ready = true;
    return 1;
}

#include "paint.h"

int32_t tenon_screen_fill(int64_t id, int32_t x0, int32_t y0, int32_t x1, int32_t y1, int32_t color,
                          int32_t alpha) {
    Paint p;
    if ((unsigned)alpha > 255 || !paint_clip(&p, id, x0, y0, x1, y1))
        return 0;
    if (!alpha || p.left >= p.right)
        return 1;
    for (int y = p.top; y < p.bottom; ++y) {
        uint8_t* dst = p.pixels + 3 * (y * p.width + p.left);
        for (int x = p.left; x < p.right; ++x, dst += 3)
            paint_rgb(dst, (uint32_t)color, (unsigned)alpha);
    }
    return 1;
}
