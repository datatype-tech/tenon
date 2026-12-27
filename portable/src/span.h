#ifndef TENON_SPAN_H
#define TENON_SPAN_H
#include "draw.h"

// Clip a scanline against all three barycentric half-spaces. In particular,
// a thin diagonal ribbon should cost roughly its visible area, not the
// area of a rectangle enclosing the entire ribbon.
typedef struct {
    float du, dv, dw, iu, iv, iw;
} Slopes;
static inline float inverse(float a) {
    return fabsf(a) > 1e-15f ? -1 / a : 0;
}
static inline Slopes slopes(float u, float v) {
    return (Slopes){u, v, -u - v, inverse(u), inverse(v), inverse(-u - v)};
}
static inline bool slice(float u, float d, float reciprocal, float* start, float* end) {
    if (reciprocal == 0)
        return u >= 0;
    float x = u * reciprocal;
    if (d > 0)
        *start = fmaxf(x, *start);
    else
        *end = fminf(x, *end);
    return *end >= *start;
}
static inline bool span(Slopes s, float u, float v, int x0, int x1, int* left, int* right) {
    float a = 0, b = x1 - x0;
    // Small bias covers round-off shared by the two triangles of a quad.
    if (!slice(u + 0.000015f, s.du, s.iu, &a, &b) || !slice(v + 0.000015f, s.dv, s.iv, &a, &b) ||
        !slice(1.000015f - u - v, s.dw, s.iw, &a, &b))
        return false;
    *left = x0 + (int)ceilf(a);
    *right = x0 + (int)b;
    return *left <= *right;
}
#endif
