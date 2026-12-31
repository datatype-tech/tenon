#ifndef TENON_POSE_MATRIX_H
#define TENON_POSE_MATRIX_H
#include "pose_columns.h"
#include <string.h>

/** Solve the positive definite damped system in place using Cholesky.
 * @param body Lower triangle and the stacked goal residuals.
 * @param n Three rows per active effector.
 */
static inline bool cholesky(PoseSolver* body, int n) {
    double(*a)[POSE_ROWS] = body->matrix;
    double* b = body->response;
    for (int i = 0; i < n; ++i) {
        for (int j = 0; j <= i; ++j) {
            double v = a[i][j];
            for (int k = 0; k < j; ++k)
                v -= a[i][k] * a[j][k];
            if (i == j) {
                if (!(v > 0 && isfinite(v)))
                    return false;
                a[i][i] = sqrt(v);
            } else {
                a[i][j] = v / a[j][j];
                b[i] -= a[i][j] * b[j];
            }
        }
        b[i] /= a[i][i];
    }
    for (int i = n - 1; i >= 0; --i) {
        for (int j = i + 1; j < n; ++j)
            b[i] -= a[j][i] * b[j];
        b[i] /= a[i][i];
        if (!isfinite(b[i]))
            return false;
    }
    return true;
}

/** Position Jacobians are cross products. Accumulate each shared ancestor's
 * 3 by 3 block directly into J W J^T without storing the full Jacobian. */
static inline void ancestor(PoseSolver* body, PoseJoint* bone) {
    int active[POSE_PINS], n = 0;
    ArmVec offset[POSE_PINS];
    for (int i = 0; i < body->pins; ++i) {
        if (!(bone->branches & (1u << i)))
            continue;
        const PosePin* pin = &body->pin[i];
        ArmVec a = sub(body->bone[pin->node].point, bone->point);
        active[n] = i;
        offset[n++] = a;
        for (int j = 0; j < n; ++j) {
            ArmVec b = offset[j];
            double d = dot(a, b);
            for (int y = 0; y < 3; ++y) {
                double* row = &body->matrix[3 * i + y][3 * active[j]];
                double z = component(b, y);
                row[0] += bone->freedom * ((y == 0 ? d : 0) - z * a.x);
                row[1] += bone->freedom * ((y == 1 ? d : 0) - z * a.y);
                row[2] += bone->freedom * ((y == 2 ? d : 0) - z * a.z);
            }
        }
    }
}

/** Solve for simultaneous joint increments. Translation is a shared degree of
 * freedom with units of length, while the angular columns are in radians. */
static inline bool gradient(PoseSolver* body, double damping) {
    double translation = body->pull * body->scale;
    double free = body->travel > 0 ? translation * translation : 0;
    int size = body->pins * 3;
    memset(body->matrix, 0, size * sizeof body->matrix[0]);
    for (int i = 0; i < body->pins; ++i) {
        PosePin* pin = &body->pin[i];
        ArmVec error = sub(pin->target, body->bone[pin->node].point);
        for (int k = 0; k < 3; ++k) {
            int row = 3 * i + k;
            body->response[row] = component(error, k);
            for (int j = 0; j < i; ++j)
                body->matrix[row][3 * j + k] = free;
            body->matrix[row][row] = free + damping * damping / fmax(pin->weight, 1e-5);
        }
    }
    for (int i = 0; i < body->count; ++i) {
        PoseJoint* j = &body->bone[i];
        j->old = j->local;
        j->turn = (ArmVec){0};
        if (!j->branches || !j->freedom)
            continue;
        if (j->range.enabled)
            axis_ancestor(body, i);
        else
            ancestor(body, j);
    }
    if (!cholesky(body, size))
        return false;
    body->advance = (ArmVec){0};
    for (int i = 0; i < body->pins; ++i) {
        double* x = body->response + 3 * i;
        ArmVec impulse = {x[0], x[1], x[2]};
        body->advance = add(body->advance, scale(impulse, free));
        const PoseJoint* end = &body->bone[body->pin[i].node];
        for (int k = end->parent; k >= 0; k = body->bone[k].parent) {
            PoseJoint* joint = &body->bone[k];
            if (!joint->freedom)
                continue;
            ArmVec torque = cross(sub(end->point, joint->point), impulse);
            if (joint->range.enabled)
                torque = axis_response(&body->basis[k], torque);
            joint->turn = add(joint->turn, scale(torque, joint->freedom));
        }
    }
    return true;
}
#endif
