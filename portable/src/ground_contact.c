#include "ground_query.h"

static double distance2(PVec a, PVec b) {
    PVec d = minus(a, b);
    return dot3(d, d);
}

/** Prefer the deepest patch. Once the manifold fills up, replace the
 * most redundant point if the candidate improves the footprint. */
void ground_touch(Contact* c, PVec n, double depth, PVec p) {
    if (c->count && dot3(n, c->n) < 0.985) {
        if (depth <= c->depth)
            return;
        c->count = 0;
    }
    if (!c->count || depth > c->depth) {
        c->n = n;
        c->depth = depth;
    }
    double near = INFINITY;
    for (int i = 0; i < c->count; ++i)
        near = fmin(near, distance2(p, c->points[i].p));
    if (near < 1e-14)
        return;
    if (c->count < MANIFOLD) {
        c->points[c->count++].p = p;
        return;
    }
    PVec center = point(c->a->p);
    int replace = -1;
    for (int i = 0; i < c->count; ++i) {
        for (int j = i + 1; j < c->count; ++j) {
            PVec x = c->points[i].p, y = c->points[j].p;
            double d = distance2(x, y);
            if (d < near) {
                near = d;
                replace = distance2(center, x) < distance2(center, y) ? i : j;
            }
        }
    }
    if (replace >= 0)
        c->points[replace].p = p;
}

static void manifold(const GroundFace* f, void* user) {
    Contact* c = user;
    Body* b = c->a;
    if (!b->shape) {
        ground_box_patch(f, b, c);
        return;
    }
    PVec center = point(b->p), n, witness;
    if (dot3(minus(center, f->p[0]), f->n) < -1e-7)
        return;
    double gap = ground_round_gap(f, b, center, &n, &witness);
    if (gap >= 0 || dot3(n, f->n) < -1e-8)
        return;
    ground_touch(c, n, -gap, minus(witness, times(n, b->half[0] + gap * 0.5)));
    if (b->shape == 2 && fabs(dot3(column(b, 1), n)) < 1e-7) {
        PVec arm = times(column(b, 1), b->half[1] - b->half[0]);
        for (int sign = -1; sign <= 1; sign += 2) {
            PVec end = plus(center, times(arm, sign));
            if (ground_inside(f, end))
                ground_touch(c, n, -gap, minus(end, times(n, b->half[0] + gap * 0.5)));
        }
    }
}

bool ground_contact(Contact* c) {
    if (c->a->ground) {
        Body* swap = c->a;
        c->a = c->b;
        c->b = swap;
    }
    c->count = 0;
    c->depth = 0;
    ground_scan(c->b->ground, point(c->a->p), pv(0, 0, 0), point(c->a->extent), manifold, c);
    return c->count != 0;
}
