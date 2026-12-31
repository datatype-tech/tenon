#include "contact.h"

/** Closest points on two finite segments. A zero span represents a sphere. */
void port_segments(PVec a, PVec u, PVec b, PVec v, PVec* x, PVec* y) {
    PVec p = minus(a, b);
    double aa = dot3(u, u), ab = dot3(u, v), bb = dot3(v, v), ap = dot3(u, p), bp = dot3(v, p);
    double det = aa * bb - ab * ab, s = 0, t = 0;
    if (det > aa * bb * 1e-12)
        s = bound((ab * bp - ap * bb) / det, 0, 1);
    if (bb > 0)
        t = bound((s * ab + bp) / bb, 0, 1);
    if (aa > 0)
        s = bound((t * ab - ap) / aa, 0, 1);
    *x = plus(a, times(u, s));
    *y = plus(b, times(v, t));
}

static PVec span(const Body* b) {
    return times(column(b, 1), 2 * (b->half[1] - b->half[0]));
}
static PVec perpendicular(PVec u, PVec v) {
    PVec n = cross3(u, v);
    if (dot3(n, n) < 1e-20) {
        PVec axis = dot3(u, u) > dot3(v, v) ? u : v;
        n = cross3(axis, pv(1, 0, 0));
        if (dot3(n, n) < 1e-20)
            n = cross3(axis, pv(0, 1, 0));
    }
    double size = sqrt(dot3(n, n));
    return size > 1e-12 ? times(n, 1 / size) : pv(0, 1, 0);
}
static bool rounded(Contact* c) {
    Body* a = c->a;
    Body* b = c->b;
    PVec u = span(a), v = span(b), x, y;
    port_segments(minus(point(a->p), times(u, 0.5)), u, minus(point(b->p), times(v, 0.5)), v, &x,
                  &y);
    PVec d = minus(x, y);
    double size = sqrt(dot3(d, d));
    c->depth = a->half[0] + b->half[0] - size;
    if (c->depth <= 0)
        return false;
    c->n = size > 1e-12 ? times(d, 1 / size) : perpendicular(u, v);
    c->count = 1;
    c->points[0].p = plus(middle(x, y), times(c->n, 0.5 * (b->half[0] - a->half[0])));
    port_capsule_pair(c);
    return true;
}

static PVec clamp_box(PVec p, const double* h) {
    for (int k = 0; k < 3; k++)
        p.v[k] = bound(p.v[k], -h[k], h[k]);
    return p;
}

/** Distance to the box is piecewise quadratic along a capsule axis.
 * Split at the six face planes and minimize the quadratic in each interval. */
static double closest(PVec p, PVec d, const double* h, PVec* x, PVec* y) {
    double edge[8] = {0, 1};
    int n = 2;
    for (int k = 0; k < 3; k++)
        if (fabs(d.v[k]) > 1e-14)
            for (int face = -1; face <= 1; face += 2) {
                double t = (face * h[k] - p.v[k]) / d.v[k];
                if (t <= 0 || t >= 1)
                    continue;
                int j = n++;
                while (j && t < edge[j - 1]) {
                    edge[j] = edge[j - 1];
                    j--;
                }
                edge[j] = t;
            }
    double best = 1e100;
    for (int i = 1; i < n; i++) {
        double mid = 0.5 * (edge[i] + edge[i - 1]), a = 0, b = 0;
        for (int k = 0; k < 3; k++) {
            double value = p.v[k] + d.v[k] * mid;
            if (fabs(value) > h[k]) {
                a += d.v[k] * d.v[k];
                b += d.v[k] * (p.v[k] - copysign(h[k], value));
            }
        }
        double t = a > 1e-22 ? bound(-b / a, edge[i - 1], edge[i]) : mid;
        PVec u = plus(p, times(d, t)), v = clamp_box(u, h);
        PVec delta = minus(u, v);
        double dist = dot3(delta, delta);
        if (dist < best) {
            best = dist;
            *x = u;
            *y = v;
        }
    }
    return sqrt(best);
}

/** Distance between the two convex shapes at a trial relative position.
 * The rounded shape must be first. Its core is a segment or a point. */
double port_round_gap(const Body* a, const Body* b, PVec delta, PVec* normal) {
    PVec u = span(a), x = delta, y = pv(0, 0, 0);
    double radius = a->half[0];
    if (b->shape) {
        PVec v = span(b);
        port_segments(minus(delta, times(u, 0.5)), u, times(v, -0.5), v, &x, &y);
        radius += b->half[0];
    } else {
        closest(local(b, minus(delta, times(u, 0.5))), local(b, u), b->half, &x, &y);
    }
    PVec d = minus(x, y);
    double distance = sqrt(dot3(d, d));
    if (!b->shape)
        d = rotate(b, d);
    *normal = distance > 1e-14 ? times(d, 1 / distance) : pv(0, 0, 0);
    return distance - radius;
}

/** If the segment enters the box, its closest-point normal is undefined.
 * The Minkowski sum's face axes are the box axes and their crosses with d. */
static PVec interior(PVec center, PVec d, Body* box, double* depth) {
    PVec result = pv(0, 0, 0);
    *depth = 1e100;
    for (int k = 0; k < 6; k++) {
        PVec n = pv(0, 0, 0);
        n.v[k % 3] = 1;
        if (k >= 3)
            n = cross3(n, d);
        double size = sqrt(dot3(n, n));
        if (size < 1e-12)
            continue;
        n = times(n, 1 / size);
        double v = dot3(center, n), r = 0.5 * fabs(dot3(d, n));
        for (int j = 0; j < 3; j++)
            r += box->half[j] * fabs(n.v[j]);
        if (r - fabs(v) < *depth) {
            *depth = r - fabs(v);
            result = times(n, v >= 0 ? 1 : -1);
        }
    }
    return result;
}
bool port_round_contact(Contact* c) {
    if (c->a->shape && c->b->shape)
        return rounded(c);
    if (!c->a->shape) {
        Body* box = c->a;
        c->a = c->b;
        c->b = box;
    }
    Body* a = c->a;
    Body* b = c->b;
    PVec center = local(b, minus(point(a->p), point(b->p))), d = local(b, span(a));
    PVec x = center, y = center, n;
    double dist = closest(minus(center, times(d, 0.5)), d, b->half, &x, &y);
    double radius = a->half[0];
    if (dist >= radius)
        return false;
    if (dist > 1e-10) {
        n = times(minus(x, y), 1 / dist);
        c->depth = radius - dist;
    } else {
        n = interior(center, d, b, &c->depth);
        c->depth += radius;
    }
    c->n = rotate(b, n);
    if (a->shape == 2 && port_capsule_face(c, center, d, x, n))
        return true;
    c->points[0].p = plus(point(b->p), rotate(b, plus(x, times(n, 0.5 * c->depth - radius))));
    c->count = 1;
    return true;
}
