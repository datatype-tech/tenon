#include "ground_query.h"

/** Continuous separating-axis test against a triangle. Use all three box
 * axes, the face normal, and each of the nine edge cross products. */
double ground_box_time(const GroundFace* f, const Body* b, PVec velocity, double skin,
                       double limit) {
    double enter = 0, exit = limit;
    PVec p[3];
    for (int i = 0; i < 3; i++)
        p[i] = minus(f->p[i], point(b->p));
    for (int i = 0; i < 13; i++) {
        PVec axis;
        if (i == 0)
            axis = f->n;
        else if (i <= 3)
            axis = column(b, i - 1);
        else {
            int edge = (i - 4) / 3;
            axis = cross3(minus(p[(edge + 1) % 3], p[edge]), column(b, (i - 4) % 3));
            double d2 = dot3(axis, axis);
            if (d2 < 1e-24)
                continue;
            axis = times(axis, 1 / sqrt(d2));
        }
        double r = port_box_radius(b, axis) - skin;
        double a = dot3(p[0], axis), h = dot3(p[1], axis), c = dot3(p[2], axis);
        double low = fmin(a, fmin(h, c)) - r, high = fmax(a, fmax(h, c)) + r;
        double v = dot3(velocity, axis);
        if (fabs(v) <= 1e-14) {
            if (low > 0 || high < 0)
                return limit;
            continue;
        }
        enter = fmax(enter, fmin(low / v, high / v));
        exit = fmin(exit, fmax(low / v, high / v));
        if (enter > exit)
            return limit;
    }
    return enter > 0 ? enter : limit;
}

/** Clip the finite triangle against the six box planes. At most nine
 * corners survive. Adjacent coplanar triangles share one contact patch. */
static int clip_side(PVec* out, const PVec* in, int n, int axis, double sign, double half) {
    int count = 0;
    PVec a = in[n - 1];
    double da = sign * a.v[axis] - half;
    for (int i = 0; i < n; ++i) {
        PVec b = in[i];
        double db = sign * b.v[axis] - half;
        if ((da < 0 && db > 0) || (da > 0 && db < 0))
            out[count++] = plus(a, times(minus(b, a), da / (da - db)));
        if (db <= 0)
            out[count++] = b;
        a = b;
        da = db;
    }
    return count;
}

void ground_box_patch(const GroundFace* f, const Body* b, Contact* c) {
    PVec center = point(b->p);
    double height = dot3(minus(center, f->p[0]), f->n);
    double depth = port_box_radius(b, f->n) - height;
    if (height < -1e-7 || depth <= 0)
        return;
    PVec in[12], tmp[12];
    int count = 3;
    for (int i = 0; i < 3; i++)
        in[i] = local(b, minus(f->p[i], center));
    for (int k = 0; k < 3; k++) {
        count = clip_side(tmp, in, count, k, 1, b->half[k]);
        if (!count)
            return;
        count = clip_side(in, tmp, count, k, -1, b->half[k]);
        if (!count)
            return;
    }
    for (int i = 0; i < count; i++) {
        PVec p = plus(center, rotate(b, in[i]));
        ground_touch(c, f->n, depth, p);
    }
}
