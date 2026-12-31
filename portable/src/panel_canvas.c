#ifndef __wasm__
#include "panel.h"
#include "screen.h"
#include <math.h>

int panel_px(const GraphicsPanel* p, int x) {
    return (int)roundf(x * p->scale);
}
void panel_box(const GraphicsPanel* p, int x, int y, int w, int h, int c, int a) {
    tenon_screen_fill(1, p->x + panel_px(p, x), p->y + panel_px(p, y), p->x + panel_px(p, x + w),
                      p->y + panel_px(p, y + h), c, a);
}
void panel_round(const GraphicsPanel* p, int x, int y, int w, int h, int r, int color, int alpha) {
    int radius = panel_px(p, r);
    int left = p->x + panel_px(p, x), right = p->x + panel_px(p, x + w);
    int top = p->y + panel_px(p, y), bottom = p->y + panel_px(p, y + h);
    tenon_screen_fill(1, left, top + radius, right, bottom - radius, color, alpha);
    for (int i = 0; i < radius; i++) {
        float dy = radius - i - .5f;
        int inset = radius - (int)roundf(sqrtf(radius * radius - dy * dy));
        tenon_screen_fill(1, left + inset, top + i, right - inset, top + i + 1, color, alpha);
        tenon_screen_fill(1, left + inset, bottom - i - 1, right - inset, bottom - i, color, alpha);
    }
}

/** Keep UTF-8 code points intact while switching between the two compact font subsets. */
static int run_end(const char* text, int first) {
    bool han = (unsigned char)text[first] >= 128;
    int end = first + 1;
    while (text[end] && ((unsigned char)text[end] >= 128) == han)
        ++end;
    return end;
}

static int stamp_run(const GraphicsPanel* p, int64_t id, int count, int pos, int line, int color) {
    for (int i = 0; i < count; i++) {
        if (!tenon_screen_glyph(id, i))
            continue;
        int left = (pos + 32) / 64 + tenon_screen_metric(id, 0);
        int top = line + tenon_screen_metric(id, 1);
        tenon_screen_stamp(1, id, left, top, p->x, p->y, p->x + p->w, p->y + p->h, color, 255);
        pos += tenon_screen_metric(id, 4);
    }
    return pos;
}

/** Align the complete label before drawing. Common single-face labels only need one shape. */
static void text_pixels(const GraphicsPanel* p, int x, int y, int px, int color, const char* s,
                        int align) {
    if (!s || !*s)
        return;
    int line = p->y + panel_px(p, y);
    int pos = (p->x + panel_px(p, x)) * 64;
    if (align) {
        for (int first = 0, end; s[first]; first = end) {
            end = run_end(s, first);
            int64_t id = (unsigned char)s[first] >= 128 ? p->han : p->latin;
            int count = tenon_screen_span(id, s, px, first, end);
            if (count < 0)
                return;
            pos -= align * 32 * tenon_screen_advance(id);
            if (!first && !s[end]) {
                stamp_run(p, id, count, pos, line, color);
                return;
            }
        }
    }
    for (int first = 0, end; s[first]; first = end) {
        end = run_end(s, first);
        int64_t id = (unsigned char)s[first] >= 128 ? p->han : p->latin;
        int count = tenon_screen_span(id, s, px, first, end);
        pos = stamp_run(p, id, count, pos, line, color);
    }
}
void panel_text(const GraphicsPanel* p, int x, int y, int size, int color, const char* s,
                int align) {
    text_pixels(p, x, y, high(1, panel_px(p, size)), color, s, align);
}

static int text_width(const GraphicsPanel* p, const char* s, int px) {
    int width = 0;
    for (int first = 0, end; s[first]; first = end) {
        end = run_end(s, first);
        int64_t id = (unsigned char)s[first] >= 128 ? p->han : p->latin;
        if (tenon_screen_span(id, s, px, first, end) > 0)
            width += tenon_screen_advance(id);
    }
    return width;
}

/** Fit both readouts in physical pixels, including at fractional UI scales. */
void panel_status(const GraphicsPanel* p, int y, const char* left, const char* right) {
    int px = high(1, panel_px(p, 13));
    int space = panel_px(p, PANEL_W - 31) - panel_px(p, 31) - high(4, panel_px(p, 10));
    while (px > 1 && text_width(p, left, px) + text_width(p, right, px) > space)
        --px;
    text_pixels(p, 31, y, px, MUTED, left, 0);
    text_pixels(p, PANEL_W - 31, y, px, GOLD, right, 2);
}
#endif
