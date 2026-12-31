#include "ground_query.h"

/** Clip a swept footprint in grid coordinates, then visit only cells in
 * the portion crossing each row. A narrow diagonal visits O(n) cells. */
static inline bool clip(double a, double v, double low, double high, double* in, double* out) {
    if (v == 0)
        return a >= low && a <= high;
    double u = (low - a) / v, w = (high - a) / v;
    *in = fmax(*in, fmin(u, w));
    *out = fmin(*out, fmax(u, w));
    return *in <= *out;
}

static inline PVec vertex(const TenonGround* g, int x, int z) {
    double u = (x - g->cells * 0.5) * g->dx, v = (z - g->cells * 0.5) * g->dz;
    return pv(g->origin[0] + u * g->ux + v * g->vx, g->origin[1] + g->y[z * (g->cells + 1) + x],
              g->origin[2] + u * g->uz + v * g->vz);
}

static inline void emit(PVec a, PVec b, PVec c, double low, double high, GroundVisit visit,
                        void* data) {
    if ((a.v[1] < low && b.v[1] < low && c.v[1] < low) ||
        (a.v[1] > high && b.v[1] > high && c.v[1] > high))
        return;
    PVec n = cross3(minus(b, a), minus(c, a));
    double area = sqrt(dot3(n, n));
    if (!(area > 0))
        return;
    bool flip = n.v[1] < 0;
    GroundFace f = {{a, flip ? c : b, flip ? b : c}, times(n, (flip ? -1 : 1) / area), area};
    visit(&f, data);
}

void ground_scan(const TenonGround* g, PVec start, PVec travel, PVec half, GroundVisit visit,
                 void* data) {
    PVec a = minus(start, point(g->origin));
    double t0 = 0, t1 = 1, mid = g->cells * 0.5;
    double r = g->extent[1] + half.v[1] + 1e-7;
    if (!clip(a.v[1], travel.v[1], -r, r, &t0, &t1))
        return;
    double u = mid + (a.v[0] * g->ux + a.v[2] * g->uz) / g->dx;
    double v = mid + (a.v[0] * g->vx + a.v[2] * g->vz) / g->dz;
    double du = (travel.v[0] * g->ux + travel.v[2] * g->uz) / g->dx;
    double dv = (travel.v[0] * g->vx + travel.v[2] * g->vz) / g->dz;
    double w = (fabs(g->ux) * half.v[0] + fabs(g->uz) * half.v[2] + 1e-7) / g->dx;
    double h = (fabs(g->vx) * half.v[0] + fabs(g->vz) * half.v[2] + 1e-7) / g->dz;
    if (!clip(u, du, -w, g->cells + w, &t0, &t1) || !clip(v, dv, -h, g->cells + h, &t0, &t1))
        return;
    int first = (int)bound(floor(v + fmin(dv * t0, dv * t1) - h), 0, g->cells - 1);
    int last = (int)bound(floor(v + fmax(dv * t0, dv * t1) + h), 0, g->cells - 1);
    for (int z = first; z <= last; z++) {
        double p = t0, q = t1;
        if (!clip(v, dv, z - h, z + 1 + h, &p, &q))
            continue;
        int left = (int)bound(floor(u + fmin(du * p, du * q) - w), 0, g->cells - 1);
        int right = (int)bound(floor(u + fmax(du * p, du * q) + w), 0, g->cells - 1);
        double y0 = start.v[1] + travel.v[1] * p, y1 = start.v[1] + travel.v[1] * q;
        double low = fmin(y0, y1) - half.v[1] - 1e-7;
        double high = fmax(y0, y1) + half.v[1] + 1e-7;
        PVec l = vertex(g, left, z), d = vertex(g, left, z + 1);
        for (int x = left; x <= right; x++) {
            PVec b = vertex(g, x + 1, z), c = vertex(g, x + 1, z + 1);
            emit(l, d, c, low, high, visit, data);
            emit(l, c, b, low, high, visit, data);
            l = b;
            d = c;
        }
    }
}

typedef struct {
    PVec start, travel;
    double best;
} Ray;

static void triangle_ray(const GroundFace* f, void* user) {
    Ray* r = user;
    double speed = dot3(r->travel, f->n);
    if (fabs(speed) < 1e-15)
        return;
    double t = dot3(minus(f->p[0], r->start), f->n) / speed;
    if (t >= 0 && t < r->best && ground_inside(f, plus(r->start, times(r->travel, t))))
        r->best = t;
}

double ground_ray(const TenonGround* g, PVec source, PVec travel, double limit) {
    Ray r = {source, travel, 2};
    ground_scan(g, source, times(travel, limit), pv(0, 0, 0), triangle_ray, &r);
    return r.best <= limit ? r.best : -1;
}
