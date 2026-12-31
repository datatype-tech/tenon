#include "joints.h"
#include "ground_query.h"

static double margin(const Body* b) {
    return fmin(b->half[0], fmin(b->half[1], b->half[2]));
}

/** Clip the time interval on each separating axis. Allow a small penetration
 * so the ordinary manifold solver can resolve impact at the selected time. */
static double boxes(const Body* a, const Body* b, PVec d, PVec v, double skin, double limit) {
    double enter = 0, exit = limit;
    for (int i = 0; i < 15; i++) {
        PVec n = port_box_axis(a, b, i);
        if (dot3(n, n) < 0.5)
            continue;
        double radius = port_box_radius(a, n) + port_box_radius(b, n) - skin;
        double position = dot3(d, n), speed = dot3(v, n);
        if (fabs(speed) < 1e-15) {
            if (fabs(position) > radius)
                return limit;
            continue;
        }
        double low = (-radius - position) / speed, high = (radius - position) / speed;
        enter = fmax(enter, fmin(low, high));
        exit = fmin(exit, fmax(low, high));
        if (exit < enter)
            return limit;
    }
    return enter > 0 ? enter : limit;
}

/** Conservative advancement. The distance to the current supporting plane
 * bounds the earliest possible contact for linear relative motion. */
static double rounded(const Body* a, const Body* b, PVec d, PVec v, double skin, double limit) {
    double t = 0;
    for (int i = 0; i < 24; i++) {
        PVec normal;
        double gap = port_round_gap(a, b, plus(d, times(v, t)), &normal);
        if (gap < -skin * 0.5)
            return t > 0 ? t : limit;
        double closing = -dot3(v, normal);
        if (closing < 1e-12)
            return limit;
        t += (gap + skin) / closing;
        if (t >= limit)
            return limit;
    }
    return limit;
}

static double sweep(const Body* a, const Body* b, double limit) {
    if (b->ground)
        return ground_toi(a, b->ground, limit);
    if (!a->shape && b->shape)
        return sweep(b, a, limit);
    PVec d = minus(point(a->p), point(b->p));
    PVec v = minus(point(a->v), point(b->v));
    for (int i = 0; i < 3; i++) {
        double extent = a->extent[i] + b->extent[i], last = d.v[i] + limit * v.v[i];
        if (fmin(d.v[i], last) > extent || fmax(d.v[i], last) < -extent)
            return limit;
    }
    double skin = fmin(1e-5, fmin(margin(a), margin(b)) * 0.001);
    return a->shape ? rounded(a, b, d, v, skin, limit) : boxes(a, b, d, v, skin, limit);
}

double port_sweep(Space* w, double limit) {
    double best = limit;
    /** Only fast bodies pay for casts. Ordinary pairs use the existing sorted
     * broad phase and discrete manifold generation. */
    for (int i = 0; i < w->count; i++) {
        Body* a = w->list + i;
        if (!a->motion || length2(a->v) * best * best <= margin(a) * margin(a))
            continue;
        for (int j = 0; j < w->count; j++) {
            Body* b = w->list + j;
            if (i == j || (!a->inverse && !b->inverse))
                continue;
            if (j < i && length2(b->v) * best * best > margin(b) * margin(b))
                continue;
            if (!w->joints || !port_joint_skip(w, a, b))
                best = sweep(a, b, best);
        }
    }
    return best;
}
