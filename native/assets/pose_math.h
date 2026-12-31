#ifndef TENON_POSE_MATH_H
#define TENON_POSE_MATH_H
#include <math.h>
#include <stdbool.h>

typedef struct {
    double x, y, z;
} ArmVec;

typedef struct {
    ArmVec v;
    double w;
} ArmQuat;

static inline ArmVec add(ArmVec a, ArmVec b) {
    return (ArmVec){a.x + b.x, a.y + b.y, a.z + b.z};
}

static inline ArmVec sub(ArmVec a, ArmVec b) {
    return (ArmVec){a.x - b.x, a.y - b.y, a.z - b.z};
}

static inline ArmVec scale(ArmVec a, double s) {
    return (ArmVec){a.x * s, a.y * s, a.z * s};
}

static inline double component(ArmVec a, int k) {
    return k == 0 ? a.x : k == 1 ? a.y : a.z;
}

static inline double dot(ArmVec a, ArmVec b) {
    return a.x * b.x + a.y * b.y + a.z * b.z;
}

static inline ArmVec cross(ArmVec a, ArmVec b) {
    return (ArmVec){a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x};
}

static inline double norm(ArmVec a) {
    return sqrt(dot(a, a));
}

static inline ArmVec unit(ArmVec a) {
    double d = norm(a);
    return d > 1e-14 ? scale(a, 1.0 / d) : (ArmVec){0};
}

static inline ArmVec clamp_length(ArmVec a, double maximum) {
    double d = norm(a);
    return d > maximum ? scale(a, maximum / d) : a;
}

static inline ArmVec perpendicular(ArmVec axis, ArmVec hint) {
    ArmVec up = sub(hint, scale(axis, dot(hint, axis)));
    if (dot(up, up) < 1e-18)
        up = cross(axis, fabs(axis.z) < 0.8 ? (ArmVec){0, 0, 1} : (ArmVec){1, 0, 0});
    return unit(up);
}

static inline ArmQuat conjugate(ArmQuat a) {
    return (ArmQuat){scale(a.v, -1), a.w};
}

static inline ArmQuat normalized(ArmQuat a) {
    double s = 1.0 / sqrt(dot(a.v, a.v) + a.w * a.w);
    return (ArmQuat){scale(a.v, s), a.w * s};
}

static inline ArmQuat product(ArmQuat a, ArmQuat b) {
    ArmVec v = add(add(scale(a.v, b.w), scale(b.v, a.w)), cross(a.v, b.v));
    return normalized((ArmQuat){v, a.w * b.w - dot(a.v, b.v)});
}

static inline ArmVec rotate(ArmQuat a, ArmVec x) {
    ArmVec t = scale(cross(a.v, x), 2);
    return add(x, add(scale(t, a.w), cross(a.v, t)));
}

/** Map a rotation vector in radians to the unit sphere, including the identity. */
static inline ArmQuat delta(ArmVec v) {
    double angle = norm(v);
    double s = angle < 1e-9 ? 0.5 : sin(angle * 0.5) / angle;
    return (ArmQuat){scale(v, s), cos(angle * 0.5)};
}

static inline ArmVec logarithm(ArmQuat q) {
    double d = norm(q.v);
    double angle = atan2(d, fabs(q.w)) * (q.w < 0 ? -2 : 2);
    return d > 1e-14 ? scale(q.v, angle / d) : (ArmVec){0};
}

/** Pick a deterministic axis when the segment and target point opposite ways. */
static inline ArmQuat between(ArmVec a, ArmVec b) {
    ArmVec x = unit(a), y = unit(b);
    double w = 1 + dot(x, y);
    if (w < 1e-10)
        return (ArmQuat){perpendicular(x, (ArmVec){0}), 0};
    return normalized((ArmQuat){cross(x, y), w});
}
#endif
