#ifndef TENON_DLSS_RESOLUTION_H
#define TENON_DLSS_RESOLUTION_H
#include "dlss_plan.h"

/** A fixed output and a stable pool of input images. The chosen preset is the upper bound.
 * Every active rectangle fits the driver interval on both axes, including odd aspect ratios. */
typedef struct {
    unsigned width, height, min_w, min_h, max_w, max_h, out_w, out_h;
    unsigned target, samples;
    double mean;
} DlssResolution;

static inline unsigned dlss_height(const DlssResolution* r, unsigned width) {
    if (width >= r->max_w)
        return r->max_h;
    unsigned h = (width * r->out_h + r->out_w / 2) / r->out_w;
    return h < r->max_h ? h : r->max_h;
}

static inline bool dlss_interval(DlssResolution* r, DlssRange range, unsigned ow, unsigned oh,
                                 unsigned goal) {
    if (goal < 30 || goal > 1000 || ow < 32 || oh < 32 || ow > 8192 || oh > 8192 || !range.min_w ||
        !range.min_h || range.min_w >= range.w || range.min_h >= range.h ||
        !dlss_size(range, ow, oh, &range.w, &range.h))
        return false;
    r->width = r->max_w = range.w;
    r->height = r->max_h = range.h;
    r->out_w = ow;
    r->out_h = oh;
    unsigned low = (ow + 2) / 3;
    if (low < range.min_w)
        low = range.min_w;
    while (low < r->max_w && dlss_height(r, low) < range.min_h)
        ++low;
    if (low >= r->max_w || dlss_height(r, low) >= range.h)
        return false;
    r->min_w = low;
    r->min_h = dlss_height(r, low);
    r->target = goal;
    r->samples = 0;
    r->mean = 0;
    return true;
}

enum { DLSS_SHRINK_SAMPLES = 6 };

/** Capture the first frame after each feedback decision when the same number
 * of images can be kept. Reserve the first and final frames at every stride.
 * @param frames Number of real frames, at least two.
 * @param room Maximum number of sampled real frames, including both endpoints.
 * @return The minimum regular stride, aligned to the feedback period when possible.
 */
static inline int dlss_review_stride(int frames, int room) {
    int base = 1 + (frames - 2) / (room - 1);
    int period = DLSS_SHRINK_SAMPLES;
    int aligned = ((base + period - 1) / period) * period;
    return aligned < frames - 1 && (frames - 2) / aligned == (frames - 2) / base ? aligned : base;
}

/** Real render time excludes inserted frames and display pacing. Wait longer before raising
 * resolution. A discontinuity or a paused process must not collapse the resolution. */
static inline bool dlss_feedback(DlssResolution* r, double seconds) {
    if (!r->target || !(seconds > 0.0 && seconds <= 1.0)) {
        r->samples = 0;
        r->mean = 0.0;
        return false;
    }
    double cost = seconds * r->target;
    r->mean = r->samples ? r->mean * .8 + cost * .2 : cost;
    if (r->samples < 1000)
        ++r->samples;
    unsigned w = r->width;
    unsigned step = (r->max_w + 31) / 32;
    if (r->mean > 1.08 && r->samples >= DLSS_SHRINK_SAMPLES) {
        if (r->mean > 1.25)
            step *= 2;
        w = step >= w - r->min_w ? r->min_w : w - step;
    } else if (r->mean < .83 && r->samples >= 16) {
        w = step >= r->max_w - w ? r->max_w : w + step;
    }
    if (r->width == w)
        return false;
    r->width = w;
    r->height = dlss_height(r, w);
    r->samples = 0;
    return true;
}
#endif
