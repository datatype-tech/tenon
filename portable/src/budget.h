#ifndef TENON_DESKTOP_BUDGET_H
#define TENON_DESKTOP_BUDGET_H
#include <math.h>
#include <stdbool.h>
#include <string.h>

typedef struct {
    double samples[5];
    int width, ceiling, floor, delay, count;
    bool gpu;
} RayBudget;

static inline RayBudget ray_budget(int width, bool gpu) {
    int limit = gpu ? 1920 : 640, initial = gpu ? 1280 : 336;
    int high = width < limit ? width : limit;
    int low = gpu ? (width + 3) / 4 : (width + 7) / 8;
    int base = gpu ? 320 : 160;
    if (low < base)
        low = base;
    return (RayBudget){.width = high < initial ? high : initial,
                       .ceiling = high,
                       .floor = low < high ? low : high,
                       .gpu = gpu,
                       .delay = 1};
}

/** Measure during motion only. A cached frame says nothing about how many
 * camera, shadow and reflection rays the system will sustain next frame. */
static inline void frame_cost(RayBudget* b, double ms, bool moving) {
    if (!moving) {
        b->count = 0;
        return;
    }
    if (!isfinite(ms) || ms <= 0)
        return;
    if (b->delay) {
        --b->delay;
        return;
    }
    b->samples[b->count++] = ms;
    if (b->count < 5)
        return;
    double sorted[5];
    for (int i = 0; i < 5; i++) {
        int j = i;
        while (j > 0 && sorted[j - 1] > b->samples[i]) {
            sorted[j] = sorted[j - 1];
            --j;
        }
        sorted[j] = b->samples[i];
    }
    memmove(b->samples, b->samples + 1, 4 * sizeof(double));
    b->count = 4;
    double target = b->gpu ? 27.0 : 50.0;
    if (sorted[2] >= target * .63 && sorted[2] <= target * 1.35)
        return;
    double scale = fmin(1.2, fmax(.65, sqrt(target / sorted[2])));
    int next = (int)round(b->width * scale / 16) * 16;
    next = next < b->floor ? b->floor : next > b->ceiling ? b->ceiling : next;
    if (next != b->width) {
        b->width = next;
        b->count = 0;
        b->delay = 8;
    }
}
#endif
