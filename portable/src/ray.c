#include "ground_query.h"

static double box(const double* p, const double* d, const double* half) {
    double lo = 0, hi = 1;
    for (int i = 0; i < 3; ++i) {
        if (fabs(d[i]) < 1e-14) {
            if (fabs(p[i]) > half[i])
                return -1;
            continue;
        }
        double t = -p[i] / d[i], span = half[i] / fabs(d[i]);
        lo = fmax(lo, t - span);
        hi = fmin(hi, t + span);
        if (lo > hi)
            return -1;
    }
    return lo;
}

static double sphere(const double* p, const double* d, double y, double r) {
    double delta[] = {p[0], p[1] - y, p[2]};
    double c = length2(delta) - r * r;
    if (c <= 0)
        return 0;
    double a = length2(d), b = d[0] * delta[0] + d[1] * delta[1] + d[2] * delta[2];
    double disc = b * b - a * c;
    if (disc < 0 || b > 0)
        return 2;
    return (-b - sqrt(disc)) / a;
}
static double capsule(const double* p, const double* d, double h, double r) {
    if (h <= 0)
        return sphere(p, d, 0, r);
    double t = fmin(sphere(p, d, h, r), sphere(p, d, -h, r));
    double a = d[0] * d[0] + d[2] * d[2], b = p[0] * d[0] + p[2] * d[2];
    double c = p[0] * p[0] + p[2] * p[2] - r * r;
    if (c <= 0 && fabs(p[1]) <= h)
        return 0;
    double disc = b * b - a * c;
    if (a > 1e-16 && disc >= 0) {
        double hit = (-b - sqrt(disc)) / a;
        if (hit >= 0 && fabs(p[1] + hit * d[1]) <= h)
            t = fmin(t, hit);
    }
    return t;
}

typedef struct {
    double origin[3], delta[3], best;
    const Body* hit;
} Probe;

static inline double ray_shape(Body* b, Probe* q) {
    if (b->ground)
        return ground_ray(b->ground, point(q->origin), point(q->delta), q->best);
    double p[3] = {0}, d[3] = {0};
    for (int a = 0; a < 3; ++a)
        for (int k = 0; k < 3; ++k) {
            p[a] += (q->origin[k] - b->p[k]) * b->rotation[k][a];
            d[a] += q->delta[k] * b->rotation[k][a];
        }
    return b->shape ? capsule(p, d, b->half[1] - b->half[0], b->half[0]) : box(p, d, b->half);
}

static inline void test_one(Body* b, Probe* q) {
    double t = ray_shape(b, q);
    /** Preserve the original slot-order tie break even when spatial order differs. */
    if (t >= 0 && t <= 1 && (!q->hit || t < q->best || (t == q->best && b < q->hit))) {
        q->hit = b;
        q->best = t;
    }
}

static void ray_test(Body* b, void* ctx) {
    test_one(b, ctx);
}

double port_ray(int64_t id, double x, double y, double z, double dx, double dy, double dz,
                int32_t layer) {
    Space* w = port_space(id);
    if (!w)
        return -1;
    w->hit = 0;
    Probe q = {.origin = {x, y, z}, .delta = {dx, dy, dz}, .best = 1};
    if (layer < -1 || layer > 1 || !valid3(x, y, z) || !valid3(dx, dy, dz) ||
        length2(q.delta) < 1e-14)
        return -1;
    if (w->count < PROBE_MIN) {
        for (int j = 0; j < w->count; ++j) {
            Body* b = w->list + j;
            if (layer < 0 || layer == (b->motion != 0))
                test_one(b, &q);
        }
    } else
        port_physics_query(w, q.origin, q.delta, NULL, layer, &q.best, ray_test, &q);
    if (!q.hit)
        return -1;
    w->hit = q.hit->key;
    return q.best;
}
