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

// A run uses a single face. Localized labels are pure Han; measurements,
// keyboard hints and names of anti-aliasing modes use the Latin face.
void panel_text(const GraphicsPanel* p, int x, int y, int size, int color, const char* s,
                int align) {
    int64_t id = (unsigned char)*s >= 128 ? p->han : p->latin;
    int count = tenon_screen_shape(id, s, high(1, panel_px(p, size)));
    int line = p->y + panel_px(p, y);
    int pos = (p->x + panel_px(p, x)) * 64 - align * 32 * tenon_screen_advance(id);
    for (int i = 0; i < count; i++) {
        if (!tenon_screen_glyph(id, i))
            continue;
        int left = (pos + 32) / 64 + tenon_screen_metric(id, 0);
        int top = line + tenon_screen_metric(id, 1);
        tenon_screen_stamp(1, id, left, top, p->x, p->y, p->x + p->w, p->y + p->h, color, 255);
        pos += tenon_screen_metric(id, 4);
    }
}
#endif
