#ifndef TENON_POSE_AXES_H
#define TENON_POSE_AXES_H
#include "pose_math.h"

/** Limits on the shortest rotation vector in the animated bone's local axes.
 * Keeping zero in the box makes radial projection preserve each interval.
 */
typedef struct {
    ArmVec low, high;
    bool enabled;
} PoseRange;

typedef struct {
    ArmVec current, column[3];
} PoseBasis;

static inline ArmVec axis_limit(const PoseRange* bounds, ArmVec v, double radius) {
    ArmVec a = bounds->low, b = bounds->high;
    ArmVec result = {fmin(b.x, fmax(a.x, v.x)), fmin(b.y, fmax(a.y, v.y)),
                     fmin(b.z, fmax(a.z, v.z))};
    return clamp_length(result, radius);
}

/** Express a local rotation vector relative to a joint's original animated orientation. */
static inline ArmVec axis_value(ArmQuat base, ArmQuat local) {
    ArmQuat q = product(conjugate(base), local);
    /** Preserve the sign chosen by delta for a half turn in a rotated basis. */
    if (fabs(q.w) < 1e-14)
        q.w = 0;
    return logarithm(q);
}

/** Differential of exp(phi) in world coordinates (left Jacobian of SO(3)).
 * @param basis World orientation of the bone before applying the IK correction.
 * @param phi Current rotation vector, in local radians.
 * @param k Local degree of freedom, X, Y or Z.
 * @return World angular velocity for one radian per second along this coordinate.
 */
static inline ArmVec axis_velocity(ArmQuat basis, ArmVec phi, int k) {
    const ArmVec axis = {k == 0, k == 1, k == 2};
    double d = dot(phi, phi);
    double a, b;
    if (d < 1e-6) {
        a = 0.5 - d / 24 + d * d / 720;
        b = 1.0 / 6 - d / 120 + d * d / 5040;
    } else {
        double t = sqrt(d);
        a = (1.0 - cos(t)) / d;
        b = (t - sin(t)) / (d * t);
    }
    ArmVec u = cross(phi, axis);
    return rotate(basis, add(axis, add(scale(u, a), scale(cross(phi, u), b))));
}

/** Map a world-space torque to derivatives for the permitted local coordinates. */
static inline ArmVec axis_response(const PoseBasis* p, ArmVec torque) {
    return (ArmVec){dot(p->column[0], torque), dot(p->column[1], torque),
                    dot(p->column[2], torque)};
}
#endif
