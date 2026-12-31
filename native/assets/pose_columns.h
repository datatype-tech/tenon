#ifndef TENON_POSE_COLUMNS_H
#define TENON_POSE_COLUMNS_H
#include "pose_solver.h"

/** Build a column for each independent degree of freedom. Ignore locked axes and
 * directions whose negative energy gradient points out through an active limit.
 * Use the very same columns in the transpose pass for the joint increments.
 */
static inline void axis_ancestor(PoseSolver* body, int node) {
    PoseJoint* bone = &body->bone[node];
    PoseBasis* basis = &body->basis[node];
    ArmQuat frame = bone->base;
    if (bone->parent >= 0)
        frame = product(body->bone[bone->parent].world, frame);
    basis->current = axis_value(bone->base, bone->local);
    for (int k = 0; k < 3; ++k) {
        basis->column[k] = (ArmVec){0};
        double lo = component(bone->range.low, k);
        double hi = component(bone->range.high, k);
        if (lo == hi)
            continue;
        ArmVec axis = axis_velocity(frame, basis->current, k);
        double values[POSE_ROWS], direction = 0;
        int rows[POSE_ROWS], n = 0;
        for (int i = 0; i < body->pins; ++i) {
            if (!(bone->branches & (1u << i)))
                continue;
            PosePin* pin = &body->pin[i];
            ArmVec end = body->bone[pin->node].point;
            ArmVec velocity = cross(axis, sub(end, bone->point));
            direction += pin->weight * dot(velocity, sub(pin->target, end));
            for (int j = 0; j < 3; ++j) {
                rows[n] = 3 * i + j;
                values[n++] = component(velocity, j);
            }
        }
        double at = component(basis->current, k);
        if ((at <= lo + 1e-12 && direction < 0) || (at >= hi - 1e-12 && direction > 0))
            continue;
        basis->column[k] = axis;
        for (int i = 0; i < n; ++i) {
            double coefficient = values[i] * bone->freedom;
            for (int j = 0; j <= i; ++j)
                body->matrix[rows[i]][rows[j]] += coefficient * values[j];
        }
    }
}

/** Apply an additive step in the same coordinates used by the Jacobian. */
static inline void axis_step(PoseJoint* joint, const PoseBasis* basis, double rate) {
    ArmVec next = add(basis->current, scale(joint->turn, rate));
    next = axis_limit(&joint->range, next, joint->angle);
    joint->local = product(joint->base, delta(next));
}
#endif
