#include "body.h"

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
double tenon_physics_ray(int64_t id, double x, double y, double z, double dx, double dy, double dz,
                         int32_t layer) {
    Space* w = port_space(id);
    if (!w)
        return -1;
    w->hit = 0;
    double start[] = {x, y, z}, delta[] = {dx, dy, dz}, best = 2;
    if (layer < -1 || layer > 1 || !valid3(x, y, z) || !valid3(dx, dy, dz) ||
        length2(delta) < 1e-14)
        return -1;
    for (int j = 0; j < w->count; ++j) {
        const Body* b = w->list + j;
        if (layer >= 0 && layer != (b->motion != 0))
            continue;
        double p[3] = {0}, d[3] = {0};
        for (int a = 0; a < 3; ++a)
            for (int k = 0; k < 3; ++k) {
                p[a] += (start[k] - b->p[k]) * b->rotation[k][a];
                d[a] += delta[k] * b->rotation[k][a];
            }
        double t =
            b->shape ? capsule(p, d, b->half[1] - b->half[0], b->half[0]) : box(p, d, b->half);
        if (t >= 0 && t <= 1 && t < best) {
            w->hit = b->key;
            best = t;
        }
    }
    return w->hit ? best : -1;
}
