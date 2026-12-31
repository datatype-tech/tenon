#include "joints.h"

typedef struct {
    SharedJoint* joint;
    Body* bodies[2];
    JointPose pose;
    double dt;
} Build;

/** Compute the effective inverse mass in world coordinates once per substep. */
static JointRow* row(Build* b, bool linear, PVec axis, double speed) {
    JointRow* r = b->joint->rows + b->joint->count++;
    *r = (JointRow){.linear = linear,
                    .axis = linear ? axis : pv(0, 0, 0),
                    .desired = speed,
                    .lower = -INFINITY,
                    .upper = INFINITY};
    for (int i = 0; i < 2; i++) {
        Body* body = b->bodies[i];
        r->arm[i] = linear ? cross3(b->pose.arm[i], axis) : axis;
        if (!body->inverse)
            continue;
        r->response[i] = port_tensor(body, r->arm[i]);
        r->mass += dot3(r->arm[i], r->response[i]) + (linear ? body->inverse : 0);
    }
    r->mass = r->mass > 0 ? 1 / r->mass : 0;
    return r;
}

/** Predict crossing of either end stop. Correct existing penetration gradually. */
static void range(Build* b, bool linear, PVec axis, double position, double lo, double hi) {
    if (lo == hi) {
        row(b, linear, axis, (lo - position) * 0.25 / b->dt);
        return;
    }
    double left = (lo - position) / b->dt, right = (hi - position) / b->dt;
    if (isfinite(left))
        row(b, linear, axis, left > 0 ? 0.25 * left : left)->lower = 0;
    if (isfinite(right))
        row(b, linear, axis, right < 0 ? 0.25 * right : right)->upper = 0;
}

static void motor(Build* b, bool linear, double position) {
    SharedJoint* j = b->joint;
    if (!j->mode)
        return;
    JointRow* r = row(b, linear, b->pose.axis, j->target);
    r->upper = j->cap * b->dt;
    r->lower = -r->upper;
    if (j->mode == 2 && r->mass > 0) {
        double omega = 6.283185307179586 * j->hz;
        double factor = 1 / (2 * j->damping + b->dt * omega);
        r->desired = (j->target - position) * omega * factor;
        r->softness = factor / (b->dt * omega * r->mass);
        r->mass = 1 / (1 / r->mass + r->softness);
    }
}

void port_joint_prepare(SharedJoint* j, Body* a, Body* body, double dt) {
    j->count = 0;
    JointPose p = port_joint_pose(j, a, body);
    Build b = {j, {a, body}, p, dt};
    double fix = -0.25 / dt;
    if (j->kind == TENON_DISTANCE) {
        double d = sqrt(length2(p.offset.v));
        PVec axis = d > 1e-9 ? times(p.offset, 1 / d) : pv(1, 0, 0);
        range(&b, true, axis, d, j->low ? j->low : -INFINITY, j->high);
        return;
    }
    if (j->kind == TENON_SLIDER) {
        /** The plane normal follows body A. Include its angular contribution. */
        b.pose.arm[0] = plus(p.arm[0], p.offset);
        row(&b, true, p.tangent, fix * dot3(p.tangent, p.offset));
        row(&b, true, p.side, fix * dot3(p.side, p.offset));
        double x = dot3(p.axis, p.offset);
        motor(&b, true, x);
        range(&b, true, p.axis, x, j->low, j->high);
    } else {
        for (int i = 0; i < 3; ++i) {
            PVec axis = pv(0, 0, 0);
            axis.v[i] = 1;
            row(&b, true, axis, fix * p.offset.v[i]);
        }
    }
    if (j->kind == TENON_BALL)
        return;
    if (j->kind == TENON_SWING && j->cone > 0) {
        range(&b, false, p.swing, p.angle, -INFINITY, j->cone);
    } else {
        row(&b, false, p.tangent, fix * p.angle * dot3(p.swing, p.tangent));
        row(&b, false, p.side, fix * p.angle * dot3(p.swing, p.side));
    }
    if (j->kind == TENON_HINGE || j->kind == TENON_SWING) {
        motor(&b, false, p.twist);
        if (j->low > -3.141592653589793 || j->high < 3.141592653589793)
            range(&b, false, p.axis, p.twist, j->low, j->high);
    } else {
        row(&b, false, p.axis, fix * p.twist);
    }
}

static void apply(JointRow* r, Body* a, Body* b, double total);

static void solve(JointRow* r, Body* a, Body* b) {
    double v = dot3(point(b->omega), r->arm[1]) - dot3(point(a->omega), r->arm[0]);
    if (r->linear)
        v += dot3(minus(point(b->v), point(a->v)), r->axis);
    double impulse = (r->desired - v - r->softness * r->applied) * r->mass;
    double total = bound(r->applied + impulse, r->lower, r->upper);
    apply(r, a, b, total);
}

static void apply(JointRow* r, Body* a, Body* b, double total) {
    double delta = total - r->applied;
    if (!delta)
        return;
    r->applied = total;
    if (r->linear) {
        increment(a->v, times(r->axis, -delta * a->inverse));
        increment(b->v, times(r->axis, delta * b->inverse));
    }
    increment(a->omega, times(r->response[0], -delta));
    increment(b->omega, times(r->response[1], delta));
}

void port_joint_step(Space* w, double dt) {
    JointBook* book = w->joints;
    for (int i = 0; i < book->count; i++) {
        SharedJoint* j = book->links + i;
        Body *a = w->list + j->index[0], *b = w->list + j->index[1];
        port_joint_prepare(j, a, b, dt);
        if (book->dt == dt)
            for (int k = 0; k < j->count; k++) {
                JointRow* r = j->rows + k;
                apply(r, a, b, bound(0.9 * j->previous[k], r->lower, r->upper));
            }
    }
    book->dt = dt;
    for (int pass = 0; pass < 12; pass++) {
        for (int i = 0; i < book->count; i++) {
            SharedJoint* j = book->links + (pass & 1 ? book->count - 1 - i : i);
            for (int k = 0; k < j->count; k++)
                solve(j->rows + k, w->list + j->index[0], w->list + j->index[1]);
        }
    }
    for (int i = 0; i < book->count; i++) {
        SharedJoint* j = book->links + i;
        PVec linear = pv(0, 0, 0);
        for (int k = 0; k < j->count; k++) {
            j->previous[k] = j->rows[k].applied;
            linear = plus(linear, times(j->rows[k].axis, j->rows[k].applied));
        }
        j->reaction = sqrt(length2(linear.v)) / dt;
    }
}
