#ifndef TENON_RELATIVE_H
#define TENON_RELATIVE_H
#include <stdbool.h>

/** Accumulate physical movement until the next simulation pump, independent
 * of render cadence. A transition cancels a queued drag from the same tick. */
typedef struct {
    double dx, dy;
    bool locked, cancel;
} Relative;

static inline void relative_frame(Relative* p) {
    p->dx = p->dy = 0;
    p->cancel = false;
}
static inline void relative_mode(Relative* p, bool locked) {
    relative_frame(p);
    p->cancel = true;
    p->locked = locked;
}
static inline double relative_limit(double x) {
    return x < -1 ? -1 : x > 1 ? 1 : x;
}
static inline void relative_move(Relative* p, double x, double y, int w, int h) {
    int side = w < h ? w : h;
    if (p->locked && side > 0) {
        p->dx = relative_limit(p->dx + x / side);
        p->dy = relative_limit(p->dy - y / side);
    }
}
#endif
