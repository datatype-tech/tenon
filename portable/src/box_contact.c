#include "contact.h"

double port_box_radius(const Body* b, PVec n) {
    double radius = 0;
    for (int i = 0; i < 3; i++)
        radius += b->half[i] * fabs(dot3(column(b, i), n));
    return radius;
}

static PVec support(const Body* b, PVec n, int exclude) {
    PVec center = point(b->p);
    for (int i = 0; i < 3; i++)
        if (i != exclude) {
            PVec u = column(b, i);
            center = plus(center, times(u, copysign(b->half[i], dot3(u, n))));
        }
    return center;
}

/** Clip a convex incident face to one of the reference face's side planes. */
static int clip(PVec* out, const PVec* in, int n, PVec axis, double limit) {
    if (!n)
        return 0;
    PVec a = in[n - 1];
    double da = dot3(a, axis) - limit;
    int count = 0;
    for (int i = 0; i < n; i++) {
        PVec b = in[i];
        double db = dot3(b, axis) - limit;
        if ((da > 0) != (db > 0))
            out[count++] = plus(a, times(minus(b, a), da / (da - db)));
        if (db <= 0)
            out[count++] = b;
        a = b;
        da = db;
    }
    return count;
}

static void manifold(Contact* c, Body* ref, Body* incident, PVec normal, int face) {
    int index = 0;
    for (int i = 1; i < 3; i++)
        if (fabs(dot3(column(incident, i), normal)) > fabs(dot3(column(incident, index), normal)))
            index = i;
    PVec axis = column(incident, index);
    PVec center =
        minus(point(incident->p), times(axis, copysign(incident->half[index], dot3(axis, normal))));
    int i = (index + 1) % 3, j = (index + 2) % 3;
    PVec a = times(column(incident, i), incident->half[i]),
         b = times(column(incident, j), incident->half[j]);
    PVec polygon[12] = {plus(plus(center, a), b), plus(minus(center, a), b),
                        minus(minus(center, a), b), minus(plus(center, a), b)};
    PVec temp[12];
    int size = 4;
    for (int side = 0; side < 3; side++)
        if (side != face) {
            PVec u = column(ref, side);
            double x = dot3(point(ref->p), u), extent = ref->half[side];
            size = clip(temp, polygon, size, u, x + extent);
            size = clip(polygon, temp, size, times(u, -1), extent - x);
        }
    double skin = fmin(0.002, 0.05 * incident->half[index]);
    double plane = dot3(normal, point(ref->p)) + ref->half[face];
    for (int k = 0; k < size && c->count < MANIFOLD; k++) {
        double distance = plane - dot3(normal, polygon[k]);
        if (distance >= -skin)
            c->points[c->count++].p = plus(polygon[k], times(normal, 0.5 * distance));
    }
}
static void edges(Contact* c, int i, int j) {
    PVec a = support(c->a, times(c->n, -1), i), b = support(c->b, c->n, j);
    PVec u = times(column(c->a, i), c->a->half[i]), v = times(column(c->b, j), c->b->half[j]);
    PVec x, y;
    port_segments(minus(a, u), times(u, 2), minus(b, v), times(v, 2), &x, &y);
    c->points[0].p = middle(x, y);
    c->count = 1;
}

PVec port_box_axis(const Body* a, const Body* b, int i) {
    if (i < 6)
        return column(i < 3 ? a : b, i % 3);
    PVec n = cross3(column(a, (i - 6) / 3), column(b, i % 3));
    double sq = dot3(n, n);
    return sq < 1e-15 ? pv(0, 0, 0) : times(n, 1 / sqrt(sq));
}

bool port_box_contact(Contact* c) {
    Body* a = c->a;
    Body* b = c->b;
    PVec delta = minus(point(a->p), point(b->p));
    int winner = 0;
    c->depth = 1e100;
    /** Six face normals and nine edge crosses. Prefer a planar contact
     * patch when two features have almost equal separating distances. */
    for (int i = 0; i < 15; i++) {
        PVec n = port_box_axis(a, b, i);
        if (dot3(n, n) < 0.5)
            continue;
        double distance = dot3(n, delta);
        double overlap = port_box_radius(a, n) + port_box_radius(b, n) - fabs(distance);
        if (overlap <= 0)
            return false;
        if (overlap + (i >= 6 && winner < 6 ? 0.0005 + overlap * 0.015 : 1e-8) < c->depth) {
            winner = i;
            c->depth = overlap;
            c->n = times(n, distance < 0 ? -1 : 1);
        }
    }
    c->count = 0;
    if (winner < 3)
        manifold(c, a, b, times(c->n, -1), winner);
    else if (winner < 6)
        manifold(c, b, a, c->n, winner - 3);
    else
        edges(c, (winner - 6) / 3, winner % 3);
    if (!c->count) {
        c->points[0].p = middle(support(a, times(c->n, -1), -1), support(b, c->n, -1));
        c->count = 1;
    }
    return true;
}
