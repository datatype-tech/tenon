#include "ground_query.h"

/** Return the separation from a finite triangle to a sphere or capsule.
 * The witness lies on the capsule axis. Include segment crossings as well
 * as the three finite edges to avoid cuts through a narrow ridge. */
double ground_round_gap(const GroundFace* f, const Body* b, PVec center, PVec* n, PVec* witness) {
    double radius = b->half[0];
    PVec arm = times(column(b, 1), b->half[1] - radius);
    double h = dot3(minus(center, f->p[0]), f->n);
    if (dot3(arm, f->n) < 0)
        arm = times(arm, -1);
    double along = dot3(arm, f->n);
    PVec a = minus(center, arm), edge = times(arm, 2);
    *n = f->n;
    *witness = a;
    if (ground_inside(f, a))
        return h - along - radius;
    if (along > 0 && fabs(h) <= along) {
        PVec cross = minus(center, times(arm, h / along));
        if (ground_inside(f, cross)) {
            *witness = cross;
            return -radius;
        }
    }
    PVec end = plus(center, arm);
    double best = INFINITY;
    if (ground_inside(f, end)) {
        best = (h + along) * (h + along);
        *witness = end;
    }
    PVec normal = times(f->n, h + along);
    for (int i = 0; i < 3; i++) {
        PVec p = f->p[i], q = f->p[(i + 1) % 3], x, y;
        port_segments(a, edge, p, minus(q, p), &x, &y);
        PVec delta = minus(x, y);
        double d2 = dot3(delta, delta);
        if (d2 < best) {
            *witness = x;
            best = d2;
            normal = delta;
        }
    }
    double d = sqrt(best);
    if (d > 1e-12)
        *n = times(normal, 1 / d);
    return d - radius;
}

typedef struct {
    const Body* body;
    PVec travel, normal;
    double time, depth, skin;
    bool found;
} Flight;

/** Conservative advancement uses the exact supporting plane of the current
 * closest feature. CCD requests a tiny penetration for the impulse solver.
 * A character sweep instead returns the first touch or initial overlap. */
static void approach(const GroundFace* f, void* data) {
    Flight* c = data;
    const Body* b = c->body;
    PVec start = point(b->p);
    if (dot3(minus(start, f->p[0]), f->n) < -1e-7)
        return;
    if (!b->shape) {
        c->time = ground_box_time(f, b, c->travel, c->skin, c->time);
        return;
    }
    /** A tangent path above the entire supporting plane cannot enter a
     * finite face. Do not mistake proximity to an internal edge for impact. */
    double support = b->half[0] + fabs(dot3(column(b, 1), f->n)) * (b->half[1] - b->half[0]);
    if (dot3(c->travel, f->n) >= -1e-12 && dot3(minus(start, f->p[0]), f->n) >= support - 1e-10)
        return;
    double t = 0;
    for (int step = 0; step < 40; step++) {
        PVec center = plus(start, times(c->travel, t)), n, point;
        double gap = ground_round_gap(f, b, center, &n, &point);
        double closing = -dot3(c->travel, n);
        double depth = t == 0 ? fmax(0, -gap) : 0;
        if (gap + c->skin <= 1e-8) {
            if (c->skin > 0 && t == 0)
                return;
            if (depth < 1e-7 && closing <= 1e-11)
                return;
            if (c->found && t == c->time &&
                (depth < c->depth || (depth == c->depth && closing <= -dot3(c->travel, c->normal))))
                return;
            c->time = t;
            c->normal = n;
            c->depth = depth;
            c->found = true;
            return;
        }
        if (closing <= 1e-11)
            return;
        t += (gap + c->skin) / closing;
        if (t > c->time + 1e-12)
            return;
        t = fmin(t, c->time);
    }
}

double ground_toi(const Body* a, const TenonGround* g, double limit) {
    double skin = fmin(1e-5, 0.001 * fmin(fmin(a->half[0], a->half[1]), a->half[2]));
    Flight c = {.body = a, .travel = point(a->v), .time = limit, .skin = skin};
    ground_scan(g, point(a->p), times(c.travel, limit), point(a->extent), approach, &c);
    return c.time;
}

void tenon_ground_cast(TenonSweep* q, int64_t key, const TenonGround* g) {
    if (key == q->ignore || q->layer == 1)
        return;
    Body b = {.shape = q->half[1] > q->half[0] ? 2 : 1,
              .rotation = {{1, 0, 0}, {0, 1, 0}, {0, 0, 1}}};
    memcpy(b.p, q->center, sizeof(b.p));
    memcpy(b.half, q->half, sizeof(b.half));
    Flight c = {.body = &b, .travel = point(q->delta), .time = q->time};
    ground_scan(g, point(b.p), times(c.travel, q->time), point(b.half), approach, &c);
    if (c.found)
        ground_cast_hit(q, key, c.normal, c.depth, c.time);
}
