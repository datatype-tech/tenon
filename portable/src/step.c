#include "joints.h"
#include "ground_query.h"

static void spin(Body* b, double dt) {
    double x = b->q[0], y = b->q[1], z = b->q[2], w = b->q[3];
    double u = b->omega[0] * dt * 0.5, v = b->omega[1] * dt * 0.5, k = b->omega[2] * dt * 0.5;
    b->q[0] += u * w + v * z - k * y;
    b->q[1] += v * w + k * x - u * z;
    b->q[2] += k * w + u * y - v * x;
    b->q[3] -= u * x + v * y + k * z;
    double n = sqrt(length2(b->q) + b->q[3] * b->q[3]);
    for (int i = 0; i < 4; ++i)
        b->q[i] /= n;
    port_orientation(b);
}

typedef struct {
    double low, high;
    Body* body;
} Interval;
enum { BATCH = 512 };
typedef struct Scratch {
    Interval sorted[BODY_CAPACITY];
    Contact pairs[BATCH];
    Solver solver;
} Scratch;

static int earlier(const void* a, const void* b) {
    const Interval *x = a, *y = b;
    if (x->low != y->low)
        return x->low < y->low ? -1 : 1;
    return (x->body->key > y->body->key) - (x->body->key < y->body->key);
}

/** Sweep along the axis with the widest distribution of centers. Bounds
 * only reject pairs. Rotated shapes are tested in the narrow phase. */
static void contacts(Space* w, double dt) {
    Scratch* temp = w->scratch;
    temp->solver.frame++;
    temp->solver.dt = dt;
    double sum[3] = {0}, moment[3] = {0};
    int count = w->count;
    for (int i = 0; i < count; i++) {
        const double* p = w->list[i].p;
        for (int d = 0; d < 3; d++) {
            sum[d] += p[d];
            moment[d] += p[d] * p[d];
        }
    }
    int axis = 0;
    for (int i = 0; i < 3; i++) {
        moment[i] -= sum[i] * sum[i] / count;
        if (moment[i] > moment[axis])
            axis = i;
    }
    Interval* sorted = temp->sorted;
    for (int i = 0; i < count; i++) {
        Body* b = w->list + i;
        double x = b->p[axis], h = b->extent[axis];
        sorted[i] = (Interval){x - h, x + h, b};
    }
    qsort(sorted, count, sizeof(Interval), earlier);
    int hits = 0;
    for (int i = 0; i < count; i++) {
        Body* a = sorted[i].body;
        for (int j = i + 1; j < count && sorted[j].low < sorted[i].high; j++) {
            Body* b = sorted[j].body;
            if (!a->inverse && !b->inverse)
                continue;
            if (fabs(a->p[0] - b->p[0]) >= a->extent[0] + b->extent[0] ||
                fabs(a->p[1] - b->p[1]) >= a->extent[1] + b->extent[1] ||
                fabs(a->p[2] - b->p[2]) >= a->extent[2] + b->extent[2])
                continue;
            if (w->joints && port_joint_skip(w, a, b))
                continue;
            Contact* c = temp->pairs + hits;
            c->a = a->key < b->key ? a : b;
            c->b = a->key < b->key ? b : a;
            bool touch = a->ground || b->ground ? ground_contact(c)
                         : a->shape || b->shape ? port_round_contact(c)
                                                : port_box_contact(c);
            if (!touch)
                continue;
            double height = dot3(c->n, point(w->gravity));
            c->a->supported |= height < -1e-7;
            c->b->supported |= height > 1e-7;
            if (++hits == BATCH) {
                port_solve(temp->pairs, hits, &temp->solver);
                hits = 0;
            }
        }
    }
    if (hits)
        port_solve(temp->pairs, hits, &temp->solver);
}
/** Put only a whole quiet, supported world to sleep. Moving kinematic
 * platforms and free-flying objects must always keep integrating. Any
 * placement, velocity, impulse, addition or removal resets the timer. */
static void resting(Space* w, double dt) {
    for (int i = 0; i < w->count; i++) {
        Body* b = w->list + i;
        if (!b->motion)
            continue;
        double speed = length2(b->v), spin = length2(b->omega);
        if (b->motion == 1 && b->anchored && speed < 1e-6 && spin < 1e-6)
            continue;
        if ((b->motion == 2 && (speed > 0 || spin > 0)) ||
            (b->motion == 1 && (!b->supported || speed > 0.000625 || spin > 0.0004))) {
            w->rest = 0;
            return;
        }
    }
    w->rest += dt;
    if (w->rest >= 0.5)
        for (int i = 0; i < w->count; i++) {
            Body* b = w->list + i;
            if (b->motion != 1)
                continue;
            memset(b->v, 0, sizeof b->v);
            memset(b->omega, 0, sizeof b->omega);
        }
}
int32_t port_step(int64_t id, double dt, int32_t n) {
    Space* w = port_space(id);
    if (!w || !(dt >= 1e-7 && dt <= 0.25) || n < 1 || n > 16)
        return 0;
    if (w->rest >= 0.5)
        return 1;
    if (w->joints && w->joints->changed)
        port_joint_roots(w);
    bool collisions = false;
    for (int i = 0; i < w->count; i++) {
        Body* b = w->list + i;
        if (!b->motion)
            continue;
        collisions |= b->inverse > 0 && w->count > 1;
        double size = fmin(b->half[0], fmin(b->half[1], b->half[2]));
        double ratio = dt * sqrt(length2(b->v)) / size;
        if (w->count > 1 && ratio > n)
            n = (int)ceil(fmin(32, ratio));
    }
    if (collisions && !w->scratch && !(w->scratch = calloc(1, sizeof(Scratch))))
        return 0;
    dt /= n;
    for (int step = 0; step < n; step++) {
        for (int i = 0; i < w->count; ++i) {
            Body* b = w->list + i;
            if (b->motion == 1)
                increment(b->v, times(point(w->gravity), dt));
        }
        if (w->joints && w->joints->count)
            port_joint_step(w, dt);
        /** Split at impacts, then integrate the remaining time with the new
         * velocities. Gravity is applied once per substep, not once per hit. */
        double left = dt;
        for (int cut = 0; left > 0; cut++) {
            double span = collisions && cut < 8 ? port_sweep(w, left) : left;
            for (int i = 0; i < w->count; i++) {
                Body* b = w->list + i;
                if (!b->motion)
                    continue;
                b->supported = false;
                increment(b->p, times(point(b->v), span));
                if (length2(b->omega) > 0)
                    spin(b, span);
            }
            if (collisions) {
                if (w->joints && w->joints->count)
                    port_joint_project(w);
                contacts(w, span);
                if (!w->joints || !w->joints->driven)
                    resting(w, span);
                if (w->rest >= 0.5)
                    return 1;
            }
            left -= span;
        }
    }
    return 1;
}
