#ifndef TENON_PAINT_H
#define TENON_PAINT_H

#include "layers.h"
#ifdef TENON_NGX
#include "vulkan/generation.h"
#endif

typedef struct {
    int left, top, right, bottom;
    unsigned width;
    uint8_t* pixels;
#ifdef TENON_NGX
    uint8_t* coverage;
#endif
} Paint;

static inline bool paint_clip(Paint* p, int64_t id, int x0, int y0, int x1, int y1) {
    Frame* f = rt_frame(id);
    if (!f || !f->display_ready || !f->display)
        return false;
    int w = (int)image_width(f, f->display_pass), h = (int)image_height(f, f->display_pass);
    if (f->display_count != (size_t)w * h)
        return false;
    *p = (Paint){x0 < 0 ? 0 : x0, y0 < 0 ? 0 : y0, x1 > w ? w : x1,
                 y1 > h ? h : y1, (unsigned)w,     f->display};
#ifdef TENON_NGX
    p->coverage = generation_coverage(f);
#endif
    return true;
}

/** The draw list can fill up on this call. Refresh CPU coverage after replaying earlier draws. */
static inline bool paint_record(Paint* p, int64_t id, int kind, uint32_t argb, uint32_t** payload) {
#ifdef TENON_PRESENT
    Frame* f = rt_frame(id);
    if (!hud_reserve(f, p->left, p->top, p->right, p->bottom, kind, argb, payload))
        return false;
#ifdef TENON_NGX
    if (!*payload)
        p->coverage = generation_coverage(f);
#endif
#else
    (void)p;
    (void)id;
    (void)kind;
    (void)argb;
    *payload = NULL;
#endif
    return true;
}

/** Accumulate straight coverage using the same source-over rule as the HUD. */
static inline void paint_rgb(const Paint* paint, uint8_t* dst, uint32_t rgb, unsigned a) {
    const unsigned b = 255 - a;
#ifdef TENON_NGX
    if (paint->coverage) {
        uint8_t* mask = paint->coverage + (dst - paint->pixels) / 3;
        *mask = (uint8_t)(a + (*mask * b + 127) / 255);
    }
#else
    (void)paint;
#endif
    dst[0] = (dst[0] * b + ((rgb >> 16) & 255) * a + 127) / 255;
    dst[1] = (dst[1] * b + ((rgb >> 8) & 255) * a + 127) / 255;
    dst[2] = (dst[2] * b + (rgb & 255) * a + 127) / 255;
}
#endif
