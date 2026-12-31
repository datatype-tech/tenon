#ifndef TENON_DLSS_PLAN_H
#define TENON_DLSS_PLAN_H
#include <stdbool.h>
#include <stdint.h>

/** Public presets are independent of SDK enum values. */
typedef struct {
    uint32_t w, h, min_w, min_h, max_w, max_h;
} DlssRange;

static inline unsigned dlss_mode(unsigned w, unsigned ow) {
    if (w >= ow)
        return 5;
    if (w * 100 >= ow * 62)
        return 1;
    if (w * 100 >= ow * 54)
        return 2;
    return w * 100 >= ow * 42 ? 3 : 4;
}

/** Reserved or removed hints must never silently fall back to an unrelated model. */
static inline bool dlss_hint(bool rr, int model) {
    if (!model)
        return true;
    return rr ? model >= 'D' && model <= 'F' : model >= 'J' && model <= 'M';
}

/** Some drivers supply only the optimum, which is then the entire supported interval. */
static inline bool dlss_size(DlssRange range, unsigned ow, unsigned oh, unsigned* w, unsigned* h) {
    if (!range.w || !range.h || range.w > ow || range.h > oh)
        return false;
    if (!*w && !*h) {
        *w = range.w;
        *h = range.h;
    }
    unsigned min_w = range.min_w ? range.min_w : range.w;
    unsigned min_h = range.min_h ? range.min_h : range.h;
    unsigned max_w = range.max_w ? range.max_w : range.w;
    unsigned max_h = range.max_h ? range.max_h : range.h;
    return *w >= min_w && *w <= max_w && *w <= ow && *w * 4 >= ow && *h >= min_h && *h <= max_h &&
           *h <= oh && *h * 4 >= oh;
}

#endif
