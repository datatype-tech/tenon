#ifndef TENON_DISPLAY_LOOKS_H
#define TENON_DISPLAY_LOOKS_H
#include <math.h>
#include <stdint.h>
#include <stdbool.h>

/** Display-referred filtering, before any UI compositing. Portable players
 * use packed BGRA, the film/export pipeline uses RGB24. */
typedef struct {
    const uint8_t* src;
    uint8_t* dst;
    int w, h, stride;
    bool fxaa;
    int style;
    float gain;
} DisplayPass;

typedef struct {
    float r, g, b;
} DisplayColor;
static inline float display_sat(float x) {
    return x < 0 ? 0 : x > 1 ? 1 : x;
}
static inline float display_smooth(float a, float b, float x) {
    float f = display_sat((x - a) / (b - a));
    return f * f * (3 - 2 * f);
}
static inline DisplayColor display_mix(DisplayColor a, DisplayColor b, float t) {
    return (DisplayColor){a.r + t * (b.r - a.r), a.g + t * (b.g - a.g), a.b + t * (b.b - a.b)};
}
static inline float display_luma(DisplayColor c) {
    return .2126f * c.r + .7152f * c.g + .0722f * c.b;
}
static inline DisplayColor display_read(const DisplayPass* p, int x, int y) {
    x = x < 0 ? 0 : x >= p->w ? p->w - 1 : x;
    y = y < 0 ? 0 : y >= p->h ? p->h - 1 : y;
    const uint8_t* q = p->src + (y * p->w + x) * p->stride;
    int k = p->stride == 3 ? 0 : 2;
    return (DisplayColor){q[k] / 255.f, q[1] / 255.f, q[2 - k] / 255.f};
}
static inline DisplayColor display_sample(const DisplayPass* p, float x, float y) {
    int i = (int)floorf(x), j = (int)floorf(y);
    DisplayColor a = display_mix(display_read(p, i, j), display_read(p, i + 1, j), x - i);
    DisplayColor b = display_mix(display_read(p, i, j + 1), display_read(p, i + 1, j + 1), x - i);
    return display_mix(a, b, y - j);
}
static inline DisplayColor display_edge(const DisplayPass* p, float x, float y, DisplayColor c) {
    const int i = (int)roundf(x), j = (int)roundf(y);
    float l = display_luma(display_read(p, i - 1, j)), r = display_luma(display_read(p, i + 1, j));
    float u = display_luma(display_read(p, i, j - 1)), d = display_luma(display_read(p, i, j + 1));
    float a = display_luma(c);
    float hi = fmaxf(a, fmaxf(fmaxf(l, r), fmaxf(u, d)));
    float lo = fminf(a, fminf(fminf(l, r), fminf(u, d)));
    if (hi - lo < fmaxf(.035f, hi * .125f))
        return c;
    float dx = d - u, dy = l - r;
    float scale = fminf(3, 1 / (fminf(fabsf(dx), fabsf(dy)) + fmaxf(.008f, (l + r + u + d) / 32)));
    dx *= scale;
    dy *= scale;
    DisplayColor narrow = display_mix(display_sample(p, x - dx / 6, y - dy / 6),
                                      display_sample(p, x + dx / 6, y + dy / 6), .5f);
    DisplayColor outer = display_mix(display_sample(p, x - dx / 2, y - dy / 2),
                                     display_sample(p, x + dx / 2, y + dy / 2), .5f);
    DisplayColor wide = display_mix(narrow, outer, .5f);
    float value = display_luma(wide);
    return value < lo || value > hi ? narrow : wide;
}
static inline DisplayColor display_grade(DisplayColor c, float r2, int style, float gain) {
    if (style < 2 || gain <= 0)
        return c;
    float y = display_luma(c);
    DisplayColor t = c;
    switch (style) {
    case 2: {
        float k = 1 - .87f * display_smooth(.16f, 1.72f, r2);
        t = (DisplayColor){c.r * k, c.g * k, c.b * k};
        break;
    }
    case 3:
        y = display_sat((y - .48f) * 1.18f + .5f);
        t = (DisplayColor){y, y, y};
        break;
    case 4: {
        float w = display_smooth(.1f, .88f, y);
        t = (DisplayColor){1.08f * c.r - .0818f + .145f * w, 1.08f * c.g - .0168f + .005f * w,
                           1.08f * c.b + .0082f - .125f * w};
        break;
    }
    case 5:
        t = (DisplayColor){c.r * 1.13f + .023f, c.g * 1.02f, c.b * .85f};
        break;
    case 6:
        t = (DisplayColor){c.r * .81f, c.g + .015f, c.b * 1.14f + .033f};
        break;
    case 7:
        t = (DisplayColor){y * 1.16f, y * 1.02f, y * .79f};
        break;
    }
    return display_mix(c, t, gain);
}

static inline void display_row(void* data, int y) {
    const DisplayPass* p = data;
    uint8_t* dest = p->dst + y * p->w * p->stride;
    int k = p->stride == 3 ? 0 : 2;
    float v = (2 * y + 1) / (float)p->h - 1;
    for (int x = 0; x < p->w; x++, dest += p->stride) {
        float u = (2 * x + 1) / (float)p->w - 1, r2 = u * u + v * v;
        float a = x, b = y;
        DisplayColor c;
        if (p->style == 1 && p->gain > 0) {
            float f = display_sat(1 - .5f * r2);
            float zoom = 1 - .38f * p->gain * f * f;
            a = (u * zoom + 1) * .5f * p->w - .5f;
            b = (v * zoom + 1) * .5f * p->h - .5f;
            c = display_sample(p, a, b);
        } else
            c = display_read(p, x, y);
        if (p->fxaa)
            c = display_edge(p, a, b, c);
        c = display_grade(c, r2, p->style, p->gain);
        dest[k] = (uint8_t)(display_sat(c.r) * 255 + .5f);
        dest[1] = (uint8_t)(display_sat(c.g) * 255 + .5f);
        dest[2 - k] = (uint8_t)(display_sat(c.b) * 255 + .5f);
        if (p->stride == 4)
            dest[3] = 255;
    }
}
#endif
