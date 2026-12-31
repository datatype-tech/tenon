#include "physics/sweep.h"
#include "ground_query.h"

/** A capsule advances by at most the gap to the current supporting plane
 * divided by approach speed. This also covers the rounded tip meeting a
 * thin edge between two ticks. No sampling distance depends on velocity. */
static bool advance(Body* a, Body* b, PVec offset, PVec v, double end, PVec* n, double* depth,
                    double* fraction) {
    const double slop = 1e-7;
    double t = 0;
    for (int i = 0; i < 40; i++) {
        PVec d = plus(offset, times(v, t));
        double gap = port_round_gap(a, b, d, n);
        if (t == 0 && gap < -slop) {
            /** Coincident segments or a segment inside a box need the
             * interior normal, not a normalized zero distance vector. */
            if (dot3(*n, *n) < 0.5) {
                Contact c = {.a = a, .b = b};
                if (!port_round_contact(&c))
                    return false;
                *n = c.n;
                gap = -c.depth;
            }
            *depth = -gap;
            *fraction = 0;
            return true;
        }
        double closing = -dot3(v, *n);
        if (!(closing > 1e-11))
            return false;
        if (gap <= slop) {
            *fraction = t;
            *depth = 0;
            return true;
        }
        t += gap / closing;
        if (t > end + 1e-12)
            return false;
        t = fmin(t, end);
    }
    return false;
}

static void consider(Body* body, void* context) {
    TenonSweep* q = context;
    if (body->key == q->ignore || (q->layer >= 0 && q->layer != (body->motion != 0)))
        return;
    for (int i = 0; i < 3; ++i)
        if (body->p[i] + body->extent[i] < q->low[i] || body->p[i] - body->extent[i] > q->high[i])
            return;
    if (body->ground) {
        tenon_ground_cast(q, body->key, body->ground);
        return;
    }
    Body player = {.shape = q->half[1] > q->half[0] ? 2 : 1,
                   .rotation = {{1, 0, 0}, {0, 1, 0}, {0, 0, 1}}};
    memcpy(player.p, q->center, sizeof(player.p));
    memcpy(player.half, q->half, sizeof(player.half));
    PVec n, v = point(q->delta);
    double depth, t;
    if (!advance(&player, body, minus(point(player.p), point(body->p)), v, q->time, &n, &depth, &t))
        return;
    ground_cast_hit(q, body->key, n, depth, t);
}

void ground_cast_hit(TenonSweep* q, int64_t key, PVec n, double depth, double t) {
    PVec v = point(q->delta);
    /** Prefer the deepest initial overlap, then the most opposing surface.
     * Resolve exact ties by the public handle, independent of tree order. */
    if (q->hit && t == q->time) {
        double current = dot3(v, point(q->normal)), next = dot3(v, n);
        if (depth < q->depth ||
            (depth == q->depth && (next > current || (next == current && key >= q->hit))))
            return;
    }
    q->hit = key;
    q->depth = depth;
    q->time = t;
    memcpy(q->normal, n.v, sizeof(q->normal));
}

void tenon_sweep_candidate(TenonSweep* q, int64_t key, int shape, int moving,
                           const double* position, const double* rotation, const double* half) {
    Body body = {.key = key, .shape = shape, .motion = moving};
    memcpy(body.p, position, sizeof(body.p));
    memcpy(body.q, rotation, sizeof(body.q));
    memcpy(body.half, half, sizeof(body.half));
    port_orientation(&body);
    consider(&body, q);
}

void tenon_sweep_shared(int64_t id, TenonSweep* q) {
    Space* w = port_space(id);
    if (!w)
        return;
    if (w->count < PROBE_MIN) {
        for (int i = 0; i < w->count; ++i)
            consider(w->list + i, q);
    } else
        port_physics_query(w, q->center, q->delta, q->half, q->layer, &q->time, consider, q);
    w->hit = q->hit;
}
