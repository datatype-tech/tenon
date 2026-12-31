#ifndef TENON_POSE_SOLVER_H
#define TENON_POSE_SOLVER_H
#include "pose_axes.h"
#include <stdint.h>

enum { POSE_JOINTS = 96, POSE_PINS = 8, POSE_ROWS = POSE_PINS * 3 };

typedef struct {
    int parent;
    unsigned branches;
    ArmVec offset, point, turn;
    ArmQuat local, base, world, old;
    double freedom, angle, length;
    PoseRange range;
} PoseJoint;

typedef struct {
    int node;
    ArmVec goal, pole, reference, target;
    ArmQuat orientation;
    double weight;
    bool lock, bend;
} PosePin;

typedef struct {
    PoseJoint bone[POSE_JOINTS];
    PoseBasis basis[POSE_JOINTS];
    PosePin pin[POSE_PINS];
    double matrix[POSE_ROWS][POSE_ROWS], response[POSE_ROWS];
    ArmVec shift, advance;
    double scale, travel, pull, tolerance;
    int count, pins, iterations;
    bool ready, hinges;
} PoseSolver;

/** Limit the change relative to the animated input while preserving its twist. */
static inline ArmQuat bounded(PoseJoint* joint, ArmQuat local) {
    if (joint->freedom == 0 || joint->angle == 0)
        return joint->base;
    if (joint->range.enabled) {
        ArmVec v = axis_value(joint->base, local);
        return product(joint->base, delta(axis_limit(&joint->range, v, joint->angle)));
    }
    ArmQuat change = product(local, conjugate(joint->base));
    if (fabs(change.w) >= cos(0.5 * joint->angle))
        return local;
    return product(delta(clamp_length(logarithm(change), joint->angle)), joint->base);
}

/** Resolve one transform after its parent. Offsets are never rescaled by the solver. */
static inline void forward(PoseSolver* body, int i) {
    PoseJoint* j = &body->bone[i];
    if (!i) {
        j->point = add(j->offset, body->shift);
        j->world = j->local;
    } else {
        const PoseJoint* p = &body->bone[j->parent];
        j->point = add(p->point, rotate(p->world, j->offset));
        j->world = product(p->world, j->local);
    }
}

static inline void project(PoseSolver* body) {
    for (int i = 0; i < body->count; ++i)
        forward(body, i);
}

/** Express a world-space correction in the axes of the original parent. */
static inline void adjust(PoseSolver* body, int k, ArmQuat turn) {
    PoseJoint* j = &body->bone[k];
    if (k) {
        ArmQuat p = body->bone[j->parent].world;
        turn = product(product(conjugate(p), turn), p);
    }
    j->local = bounded(j, product(turn, j->old));
}
#endif
