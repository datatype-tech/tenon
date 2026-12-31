#ifndef TENON_SNAPSHOT_TANGENT
#define TENON_SNAPSHOT_TANGENT
#include "snapshot.h"
#include "../render/cutout.h"
#include <math.h>

static Vec4 delta(Vec4 a, Vec4 b) {
    return (Vec4){a.x - b.x, a.y - b.y, a.z - b.z, 0};
}

static Vec4 scaled(Vec4 a, double s) {
    return (Vec4){a.x * s, a.y * s, a.z * s, 0};
}

static Vec4 perpendicular(Vec4 u, Vec4 v) {
    return (Vec4){u.y * v.z - u.z * v.y, u.z * v.x - u.x * v.z, u.x * v.y - u.y * v.x, 0};
}

static double dot(Vec4 a, Vec4 b) {
    return (double)a.x * b.x + (double)a.y * b.y + (double)a.z * b.z;
}

/** Match the per-triangle tangent basis used by Tenon's texture sampler. */
static Vec4 tangent(const Vertex* tri, Vec4 n, const Scene* s) {
    int material = (int)tri[0].position.w;
    const Texture* normal = &s->materials[material].maps[3];
    const Mapping* mapping = &s->mapping[material][3];
    Vec4 coord[3] = {0};
    for (int i = 0; i < 3; ++i)
        map_coord(normal, mapping, tri[i].coordinate, &coord[i].x, &coord[i].y);
    Vec4 a = delta(tri[1].position, tri[0].position);
    Vec4 b = delta(tri[2].position, tri[0].position);
    Vec4 uv = delta(coord[1], coord[0]);
    Vec4 st = delta(coord[2], coord[0]);
    double det = (double)uv.x * st.y - (double)uv.y * st.x;
    Vec4 t = delta(scaled(a, st.y), scaled(b, uv.y));
    t = delta(t, scaled(n, dot(t, n) / dot(n, n)));
    if (fabs(det) < 1e-12 || dot(t, t) < 1e-16) {
        Vec4 axis = fabs(n.y) < 0.9 ? (Vec4){0, 1, 0, 0} : (Vec4){1, 0, 0, 0};
        t = perpendicular(axis, n);
    }
    t = scaled(t, (det < 0 ? -1.0 : 1.0) / sqrt(dot(t, t)));
    t.w = dot(perpendicular(a, b), n) * det < 0 ? -1 : 1;
    return t;
}

#endif
