#ifndef TENON_POSE_SEED_H
#define TENON_POSE_SEED_H
#include "pose_solver.h"

/** Choose the pole plane before the least-squares pass. Restrict the seed to
 * unshared links, so another goal cannot change the result by being listed last. */
static inline void seed(PoseSolver* body, int index) {
    PosePin* pin = &body->pin[index];
    int c = pin->node;
    int b = body->bone[c].parent;
    int a = b > 0 ? body->bone[b].parent : -1;
    if (a < 0 || body->bone[a].branches != (1u << index) || norm(body->bone[b].offset) < 1e-8) {
        /** A single straight link pointing away from the goal has a zero
         * angular gradient. Rotate about a stable axis before descending. */
        PoseJoint* joint = &body->bone[b];
        ArmVec from = sub(body->bone[c].point, joint->point);
        ArmVec to = sub(pin->target, joint->point);
        double length = norm(from) * norm(to);
        if (joint->branches == (1u << index) && dot(from, to) < -0.999999 * length) {
            joint->old = joint->local;
            ArmVec change = logarithm(between(from, to));
            adjust(body, b, delta(scale(change, joint->freedom * pin->weight)));
            forward(body, b);
            forward(body, c);
        }
        return;
    }
    PoseJoint* start = &body->bone[a];
    PoseJoint* mid = &body->bone[b];
    PoseJoint* end = &body->bone[c];
    ArmVec target = sub(pin->target, start->point);
    double d = norm(target), u = norm(mid->offset), v = norm(end->offset);
    if (u < 1e-8 || v < 1e-8)
        return;
    ArmVec ab = sub(mid->point, start->point);
    ArmVec ac = sub(end->point, start->point);
    if (!pin->bend && (norm(cross(ab, ac)) > u * v * 1e-6 || (d >= u + v && dot(ac, target) >= 0)))
        return;
    ArmVec axis = unit(d > 1e-10 ? target : ab);
    ArmVec normal = perpendicular(axis, pin->bend ? sub(pin->pole, start->point) : ab);
    double reach = fmin(u + v, fmax(fabs(u - v), fmax(d, 1e-10)));
    double x = (u * u - v * v + reach * reach) / (2 * reach);
    ArmVec elbow = add(scale(axis, x), scale(normal, sqrt(fmax(0, u * u - x * x))));
    start->old = start->local;
    ArmVec change = logarithm(between(ab, elbow));
    adjust(body, a, delta(scale(change, start->freedom * pin->weight)));
    forward(body, a);
    forward(body, b);
    forward(body, c);
    mid->old = mid->local;
    ArmVec goal = sub(add(start->point, scale(axis, reach)), mid->point);
    change = logarithm(between(sub(end->point, mid->point), goal));
    adjust(body, b, delta(scale(change, mid->freedom * pin->weight)));
    forward(body, b);
    forward(body, c);
}
/** Find the closest reachable point on an isolated end hinge's circular arc.
 * The objective has zero gradient at the opposite pole. Comparing both endpoints
 * also handles a one-sided hinge whose longer route crosses the half-turn branch.
 */
static inline void seed_hinge(PoseSolver* body, int index) {
    PosePin* pin = &body->pin[index];
    int parent = body->bone[pin->node].parent;
    PoseJoint* joint = &body->bone[parent];
    if (!joint->range.enabled || !joint->freedom || joint->branches != (1u << index))
        return;
    int axis = -1;
    for (int k = 0; k < 3; ++k) {
        if (component(joint->range.low, k) == component(joint->range.high, k))
            continue;
        if (axis >= 0)
            return;
        axis = k;
    }
    if (axis < 0)
        return;
    ArmQuat frame = joint->base;
    if (parent)
        frame = product(body->bone[joint->parent].world, frame);
    ArmVec normal = {axis == 0, axis == 1, axis == 2};
    ArmVec arm = body->bone[pin->node].offset;
    ArmVec target = rotate(conjugate(frame), sub(pin->target, joint->point));
    ArmVec tangent = cross(normal, arm);
    double c = dot(tangent, cross(normal, target)), s = dot(tangent, target);
    if (fabs(c) + fabs(s) < 1e-16)
        return;
    double lo = fmax(-joint->angle, component(joint->range.low, axis));
    double hi = fmin(joint->angle, component(joint->range.high, axis));
    double angle = atan2(s, c);
    if (angle < lo || angle > hi)
        angle = c * cos(lo) + s * sin(lo) >= c * cos(hi) + s * sin(hi) ? lo : hi;
    joint->local = product(joint->base, delta(scale(normal, angle * joint->freedom)));
}
#endif
