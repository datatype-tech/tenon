#ifndef TENON_PAINT_H
#define TENON_PAINT_H

#include "scene.h"

typedef struct {
    int left, top, right, bottom;
    unsigned width;
    uint8_t* pixels;
} Paint;

static inline bool paint_clip(Paint* p, int64_t id, int x0, int y0, int x1, int y1) {
    Frame* f = rt_frame(id);
    if (!f || !f->display_ready || !f->display)
        return false;
    int w = (int)image_width(f, f->display_pass), h = (int)image_height(f, f->display_pass);
    if (f->display_count != (size_t)w * h)
        return false;
    *p = (Paint){x0 < 0 ? 0 : x0, y0 < 0 ? 0 : y0, x1 > w ? w : x1, y1 > h ? h : y1,
                 (unsigned)w, f->display};
    return true;
}

static inline void paint_rgb(uint8_t* dst, uint32_t rgb, unsigned a) {
    const unsigned b = 255 - a;
    dst[0] = (dst[0] * b + ((rgb >> 16) & 255) * a + 127) / 255;
    dst[1] = (dst[1] * b + ((rgb >> 8) & 255) * a + 127) / 255;
    dst[2] = (dst[2] * b + (rgb & 255) * a + 127) / 255;
}
#endif
