#include "../screen.h"
#include "scene.h"
#include <stdlib.h>
#include "looks.h"
#ifdef TENON_PRESENT
#include "vulkan/display.h"
#endif
#ifdef TENON_NGX
#include "vulkan/generation.h"
#endif

#ifndef TENON_PRESENT
bool screen_host(const Frame* f) {
    return f && f->display_ready;
}
#endif

static void invalidate(Frame* f) {
#ifdef TENON_NGX
    if (f->display_ready)
        generation_invalidate(f);
#endif
#ifdef TENON_PRESENT
    HudQueue* q = hud_queue(f);
    if (q)
        q->recording = false;
#endif
    f->display_ready = false;
}

int32_t tenon_screen_effects(int64_t id, int32_t fxaa, int32_t filter, int32_t strength) {
    Frame* f = rt_frame(id);
    if (!f || (unsigned)fxaa > 1 || (unsigned)filter > 7 || (unsigned)strength > 100)
        return 0;
    if (f->display_fxaa != fxaa || f->display_style != filter || f->display_strength != strength)
        invalidate(f);
    f->display_fxaa = fxaa;
    f->display_style = filter;
    f->display_strength = strength;
    return 1;
}

static bool cached(const Frame* f, int pass, double exposure, int tone) {
    return f && f->completed && f->display_ready && f->display_pass == pass &&
           f->display_exposure == exposure && f->display_tone == tone;
}

bool screen_ready(const Frame* f, int pass, double exposure, int tone) {
    return cached(f, pass, exposure, tone) && screen_host(f);
}

int32_t tenon_screen_begin(int64_t id, int32_t width, int32_t height, int32_t pass, double exposure,
                           int32_t tone) {
    Frame* f = rt_frame(id);
    if (!f || !f->completed || (!f->pixels && pass) || image_width(f, pass) != (unsigned)width ||
        image_height(f, pass) != (unsigned)height || pass < 0 || pass > 7 ||
        !(exposure >= -30 && exposure <= 30) || tone < 0 || tone > 3)
        return 0;
    if (cached(f, pass, exposure, tone))
        return 2;
    size_t count = (size_t)width * height;
    if (!f->display || f->display_count != count) {
        uint8_t* p = realloc(f->display, 3 * count);
        if (!p)
            return 0;
        f->display = p;
        f->display_count = count;
    }
    invalidate(f);
    f->written = 0;
    f->display_pass = pass;
    f->display_exposure = exposure;
    f->display_tone = tone;
#ifdef TENON_PRESENT
    if (!pass && display_matches(f, exposure, tone)) {
        if (hud_begin(f)) {
            f->written = f->display_count;
            f->display_ready = true;
            return 2;
        }
        if (!display_read_rgb(f))
            return 0;
        f->written = f->display_count;
        return tenon_screen_finish(id) ? 2 : 0;
    }
#endif
    return f->display != NULL;
}

int32_t tenon_screen_put(int64_t id, int32_t index, int32_t color) {
    Frame* f = rt_frame(id);
    if (!f || !f->display || (unsigned)index >= f->display_count ||
        (!f->display_ready && (unsigned)index != f->written))
        return 0;
#ifdef TENON_PRESENT
    if (hud_queue(f)) {
        int x = index % f->resolved_width, y = index / f->resolved_width;
        uint32_t* payload;
        if (!hud_reserve(f, x, y, x + 1, y + 1, HUD_SOLID, (uint32_t)color | 0xff000000u, &payload))
            return 0;
        if (payload)
            return 1;
    }
#endif
    uint8_t* rgb = f->display + index * 3;
    rgb[0] = (uint8_t)((uint32_t)color >> 16);
    rgb[1] = (uint8_t)((uint32_t)color >> 8);
    rgb[2] = (uint8_t)color;
    if (!f->display_ready)
        ++f->written;
#ifdef TENON_NGX
    else {
        uint8_t* mask = generation_coverage(f);
        if (mask)
            mask[index] = 255;
    }
#endif
    return 1;
}

int32_t tenon_screen_get(int64_t id, int32_t index) {
    Frame* f = rt_frame(id);
    if (!f || !f->display_ready || (unsigned)index >= f->display_count || !screen_host(f))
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
#ifdef TENON_NGX
    if (!f->display_ready && !f->display_pass)
        generation_background(f);
#endif
    f->display_ready = true;
    return 1;
}

#include "paint.h"

int32_t tenon_screen_fill(int64_t id, int32_t x0, int32_t y0, int32_t x1, int32_t y1, int32_t color,
                          int32_t alpha) {
    Paint p;
    if ((unsigned)alpha > 255 || !paint_clip(&p, id, x0, y0, x1, y1))
        return 0;
    if (!alpha || p.left >= p.right || p.top >= p.bottom)
        return 1;
    uint32_t* payload;
    uint32_t argb = ((uint32_t)alpha << 24) | (color & 0xffffff);
    if (!paint_record(&p, id, HUD_SOLID, argb, &payload))
        return 0;
    if (payload)
        return 1;
    for (int y = p.top; y < p.bottom; ++y) {
        uint8_t* dst = p.pixels + 3 * (y * p.width + p.left);
        for (int x = p.left; x < p.right; ++x, dst += 3)
            paint_rgb(&p, dst, (uint32_t)color, (unsigned)alpha);
    }
    return 1;
}
