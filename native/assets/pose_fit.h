#ifndef TENON_POSE_FIT_H
#define TENON_POSE_FIT_H
#include "pose_matrix.h"
#include "pose_seed.h"

/** Squared distance to the blended targets. Keep the largest residual for stopping. */
static inline double energy(PoseSolver* s, double* peak) {
    double value = 0;
    *peak = 0;
    for (int i = 0; i < s->pins; ++i) {
        PosePin* p = &s->pin[i];
        ArmVec gap = sub(s->bone[p->node].point, p->target);
        double d = dot(gap, gap);
        value += p->weight * d;
        *peak = fmax(d, *peak);
    }
    return value;
}

/** Backtrack near joint limits and singularities. A rejected pass restores both
 * the parent frames and the root translation before trying a shorter step. */
static inline bool descend(PoseSolver* s, double* value, double* peak) {
    double largest = norm(s->advance) / s->scale;
    for (int i = 0; i < s->count; ++i)
        largest = fmax(largest, norm(s->bone[i].turn));
    double rate = largest > 0.45 ? 0.45 / largest : 1.0;
    ArmVec start = s->shift;
    for (int step = 0; step < 6; ++step) {
        s->shift = clamp_length(add(start, scale(s->advance, rate)), s->travel);
        for (int i = 0; i < s->count; ++i) {
            PoseJoint* j = &s->bone[i];
            if (!j->branches || !j->freedom)
                continue;
            if (j->range.enabled)
                axis_step(j, &s->basis[i], rate);
            else
                adjust(s, i, delta(scale(j->turn, rate)));
        }
        project(s);
        double next_peak;
        double next = energy(s, &next_peak);
        if (next < *value) {
            *value = next;
            *peak = next_peak;
            return true;
        }
        for (int i = 0; i < s->count; ++i)
            s->bone[i].local = s->bone[i].old;
        s->shift = start;
        project(s);
        rate *= 0.5;
    }
    return false;
}

static inline void prepare(PoseSolver* s) {
    project(s);
    for (int i = 0; i < s->pins; ++i) {
        PosePin* p = &s->pin[i];
        PoseJoint* j = &s->bone[p->node];
        p->reference = j->point;
        p->orientation = j->world;
        p->target = add(j->point, scale(sub(p->goal, j->point), p->weight));
    }
    for (int i = 0; i < s->pins; ++i)
        seed(s, i);
    project(s);
    if (s->hinges) {
        for (int i = 0; i < s->pins; ++i)
            seed_hinge(s, i);
        project(s);
    }
}

/** Reorient terminal joints after solving. The pinned point is unaffected. */
static inline void preserve(PoseSolver* s) {
    for (int i = 0; i < s->pins; ++i) {
        PosePin* p = &s->pin[i];
        if (!p->lock)
            continue;
        PoseJoint* j = &s->bone[p->node];
        ArmVec v = logarithm(product(p->orientation, conjugate(j->world)));
        j->old = j->local;
        adjust(s, p->node, delta(scale(v, p->weight * j->freedom)));
        forward(s, p->node);
    }
}

/** Optimize all live targets together, damping ill-conditioned poses in model units.
 * @return Number of accepted iterations or -1 on invalid arithmetic.
 */
static inline int fit(PoseSolver* s) {
    prepare(s);
    double peak;
    double value = energy(s, &peak);
    int passes = 0;
    for (; passes < s->iterations && peak > s->tolerance * s->tolerance; ++passes) {
        if (!gradient(s, s->scale * 0.012))
            return -1;
        if (!descend(s, &value, &peak))
            break;
    }
    if (!isfinite(value))
        return -1;
    preserve(s);
    return passes;
}
#endif
