#include "contact.h"

/** Parallel capsules may meet along an interval. Resolving only one end
 * introduces spin even for a centered, head-on collision. */
void port_capsule_pair(Contact* c) {
    const Body *a = c->a, *b = c->b;
    if (a->shape != 2 || b->shape != 2)
        return;
    PVec axis = column(a, 1);
    if (fabs(dot3(axis, column(b, 1))) < 1 - 1e-10 || fabs(dot3(c->n, axis)) > 1e-6)
        return;
    double u = a->half[1] - a->half[0], v = b->half[1] - b->half[0];
    double offset = dot3(minus(point(b->p), point(a->p)), axis);
    double low = fmax(-u, offset - v), high = fmin(u, offset + v);
    if (high - low <= 1e-7)
        return;
    PVec base = plus(point(a->p), times(c->n, 0.5 * c->depth - a->half[0]));
    c->count = 2;
    c->points[0].p = plus(base, times(axis, low));
    c->points[1].p = plus(base, times(axis, high));
}

/** Clip the projected capsule segment against the face, even if both capsule
 * tips extend past the box. Coordinates here are in the box's local frame. */
bool port_capsule_face(Contact* c, PVec center, PVec d, PVec x, PVec n) {
    Body* box = c->b;
    double radius = c->a->half[0], slope = dot3(d, n);
    if (fabs(slope) >= fmin(0.003, 0.05 * radius))
        return false;
    PVec tangent = minus(d, times(n, slope));
    double distance = radius - c->depth + dot3(minus(center, x), n);
    PVec base = minus(center, times(n, distance));
    double lo = -0.5, hi = 0.5;
    for (int k = 0; k < 3; ++k) {
        double v = tangent.v[k], p = base.v[k], h = box->half[k];
        if (fabs(v) < 1e-12) {
            if (fabs(p) > h + 1e-8)
                return false;
            continue;
        }
        double a = (-h - p) / v, b = (h - p) / v;
        lo = fmax(lo, fmin(a, b));
        hi = fmin(hi, fmax(a, b));
    }
    if (hi - lo <= 1e-6)
        return false;
    c->count = 2;
    for (int i = 0; i < 2; ++i) {
        double t = i ? hi : lo;
        PVec mid =
            plus(plus(base, times(tangent, t)), times(n, 0.5 * (distance + t * slope - radius)));
        c->points[i].p = plus(point(box->p), rotate(box, mid));
    }
    return true;
}
