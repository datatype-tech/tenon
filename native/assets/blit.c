#include "sprite.h"
#include "../screen.h"
#include <stdbool.h>
#ifdef TENON_PORTABLE
#include "player.h"
#else
#include "../render/paint.h"
#endif

typedef struct {
    int i, j;
    unsigned weight;
} Sample;
typedef struct {
    unsigned r, g, b, a;
} RGBA;

/** Map pixel centers before clipping. Clamp both taps to the source rectangle,
 * so an adjacent frame in a sheet can never bleed across a scaled sprite. */
static Sample lookup(int64_t i, int64_t dest, int source, bool flip, bool smooth) {
    if (flip)
        i = dest - 1 - i;
    int v = (int)(((2 * i + 1) * source * 128) / dest);
    if (!smooth)
        return (Sample){v >> 8, v >> 8, 0};
    v -= 128;
    if (v < 0)
        return (Sample){0, 0, 0};
    int x = v >> 8;
    return (Sample){x, x + 1 < source ? x + 1 : x, (unsigned)v & 255};
}

static RGBA filter(const uint8_t* base, int stride, Sample x, Sample y) {
    const uint8_t* first = base + y.i * stride;
    const uint8_t* a = first + 4 * x.i;
    if (!(x.weight | y.weight))
        return (RGBA){a[0], a[1], a[2], a[3]};
    const uint8_t* last = base + y.j * stride;
    const uint8_t* b = first + 4 * x.j;
    const uint8_t* c = last + 4 * x.i;
    const uint8_t* d = last + 4 * x.j;
    unsigned p = (256 - x.weight) * (256 - y.weight) * a[3];
    unsigned q = x.weight * (256 - y.weight) * b[3];
    unsigned r = (256 - x.weight) * y.weight * c[3];
    unsigned s = x.weight * y.weight * d[3];
    unsigned sum = p + q + r + s;
    if (!sum)
        return (RGBA){0};
    /** Interpolate premultiplied colors then convert back to straight alpha. */
    unsigned rgb[3];
    for (int k = 0; k < 3; k++)
        rgb[k] = (a[k] * p + b[k] * q + c[k] * r + d[k] * s + sum / 2) / sum;
    return (RGBA){rgb[0], rgb[1], rgb[2], (sum + 32768) >> 16};
}

static unsigned tint(RGBA c, unsigned color) {
    if (color == 0xffffff)
        return (c.r << 16) | (c.g << 8) | c.b;
    unsigned r = (c.r * ((color >> 16) & 255) + 127) / 255;
    unsigned g = (c.g * ((color >> 8) & 255) + 127) / 255;
    unsigned b = (c.b * (color & 255) + 127) / 255;
    return (r << 16) | (g << 8) | b;
}

int32_t tenon_screen_blit(int64_t id, int64_t handle, int32_t sx, int32_t sy, int32_t sw,
                          int32_t sh, int32_t dx, int32_t dy, int32_t right, int32_t bottom,
                          int32_t x0, int32_t y0, int32_t x1, int32_t y1, int32_t color,
                          int32_t alpha, int32_t flags) {
    const Sprite* sprite = sprite_lookup(handle);
    if (!sprite || sx < 0 || sy < 0 || sw <= 0 || sh <= 0 || sw > sprite->width - sx ||
        sh > sprite->height - sy || (unsigned)alpha > 255 || (unsigned)flags > 7 || right < dx ||
        bottom < dy)
        return 0;
    if (x0 < dx)
        x0 = dx;
    if (y0 < dy)
        y0 = dy;
    if (x1 > right)
        x1 = right;
    if (y1 > bottom)
        y1 = bottom;
#ifdef TENON_PORTABLE
    if (id != 1 || !screen.pixels)
        return 0;
    x0 = high(0, x0);
    y0 = high(0, y0);
    x1 = low(screen.width, x1);
    y1 = low(screen.height, y1);
#else
    Paint paint;
    if (!paint_clip(&paint, id, x0, y0, x1, y1))
        return 0;
    x0 = paint.left;
    y0 = paint.top;
    x1 = paint.right;
    y1 = paint.bottom;
#endif
    if (!alpha || x0 >= x1 || y0 >= y1)
        return 1;
#ifndef TENON_PORTABLE
    uint32_t* payload;
    if (!paint_record(&paint, id, HUD_BITMAP, 0, &payload))
        return 0;
#endif
    int64_t w = (int64_t)right - dx, h = (int64_t)bottom - dy;
    int stride = 4 * sprite->width;
    const uint8_t* data = sprite->pixels + sy * stride + 4 * sx;
    for (int y = y0; y < y1; y++) {
        Sample v = lookup((int64_t)y - dy, h, sh, flags & 4, flags & 1);
        for (int x = x0; x < x1; x++) {
            Sample u = lookup((int64_t)x - dx, w, sw, flags & 2, flags & 1);
            RGBA pixel = filter(data, stride, u, v);
            unsigned opacity = (pixel.a * alpha + 127) / 255;
            if (!opacity)
                continue;
            unsigned rgb = tint(pixel, color);
#ifdef TENON_PORTABLE
            uint32_t* dst = screen.pixels + y * screen.width + x;
            *dst = blend(*dst, rgb, opacity);
#else
            if (payload)
                payload[(y - y0) * (x1 - x0) + (x - x0)] = (opacity << 24) | rgb;
            else
                paint_rgb(&paint, paint.pixels + 3 * (y * paint.width + x), rgb, opacity);
#endif
        }
    }
    return 1;
}
