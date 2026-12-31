#include "joints.h"

/** A split position solve removes integration drift without feeding the correction
 * into next frame's kinetic energy. Both free bodies move around their shared centre. */
static void turn(Body* b, PVec rotation, double weight) {
    if (!b->inverse)
        return;
    PVec u = times(rotation, weight * 0.5), v = point(b->q);
    double w = b->q[3];
    increment(b->q, plus(times(u, w), cross3(u, v)));
    b->q[3] -= dot3(u, v);
    double scale = 1 / sqrt(length2(b->q) + b->q[3] * b->q[3]);
    for (int k = 0; k < 4; k++)
        b->q[k] *= scale;
    port_orientation(b);
}

static PVec difference(const SharedJoint* j, const JointPose* p) {
    double swivel = p->angle;
    double twist = p->twist;
    if (j->kind == TENON_HINGE || j->kind == TENON_SWING)
        twist -= bound(twist, j->low, j->high);
    if (j->kind == TENON_SWING)
        swivel = fmax(0, swivel - j->cone);
    return plus(times(p->swing, swivel), times(p->axis, twist));
}

static bool project(SharedJoint* j, Body* a, Body* b, double strength) {
    JointPose p = port_joint_pose(j, a, b);
    double ratio = strength / (a->inverse + b->inverse);
    bool changed = false;
    if (j->kind != TENON_BALL && j->kind != TENON_DISTANCE) {
        PVec angle = difference(j, &p);
        if (length2(angle.v) > 1e-14) {
            turn(a, angle, ratio * a->inverse);
            turn(b, angle, -ratio * b->inverse);
            p.axis = rotate(a, j->frame[0].axis);
            PVec pa = plus(point(a->p), rotate(a, j->frame[0].anchor));
            PVec pb = plus(point(b->p), rotate(b, j->frame[1].anchor));
            p.offset = minus(pb, pa);
            changed = true;
        }
    }
    PVec offset = p.offset;
    if (j->kind == TENON_SLIDER) {
        double allowed = bound(dot3(p.axis, offset), j->low, j->high);
        offset = minus(offset, times(p.axis, allowed));
    } else if (j->kind == TENON_DISTANCE) {
        double length = sqrt(length2(offset.v));
        double gap = length - bound(length, j->low, j->high);
        offset = length > 1e-10 ? times(offset, gap / length) : pv(gap, 0, 0);
    }
    if (length2(offset.v) <= 1e-14)
        return changed;
    increment(a->p, times(offset, ratio * a->inverse));
    increment(b->p, times(offset, -ratio * b->inverse));
    return true;
}

void port_joint_project(Space* w) {
    JointBook* book = w->joints;
    int count = book->count;
    for (int pass = 0; pass < (count == 1 ? 2 : 5); pass++) {
        bool changed = false;
        for (int i = 0; i < count; i++) {
            SharedJoint* j = book->links + (pass & 1 ? count - 1 - i : i);
            changed |= project(j, w->list + j->index[0], w->list + j->index[1], 0.9);
        }
        if (!changed)
            break;
    }
}

static uint16_t root(uint16_t* list, uint16_t i) {
    while (list[i] != i) {
        list[i] = list[list[i]];
        i = list[i];
    }
    return i;
}

/** Classify support only when the graph changes. Component zero contains
 * all stationary anchors. Loose, unsupported components never go to sleep. */
void port_joint_roots(Space* w) {
    JointBook* book = w->joints;
    uint16_t parent[BODY_CAPACITY + 1] = {0};
    book->changed = book->driven = false;
    book->dt = 0;
    for (int i = 0; i < w->count; i++)
        parent[i + 1] = w->list[i].inverse ? (uint16_t)(i + 1) : 0;
    for (int i = 0; i < book->count; i++) {
        SharedJoint* j = book->links + i;
        uint16_t a = root(parent, j->index[0] + 1), b = root(parent, j->index[1] + 1);
        parent[a > b ? a : b] = a > b ? b : a;
        book->driven |= j->mode != 0;
    }
    for (int i = 0; i < w->count; i++)
        w->list[i].anchored = root(parent, i + 1) == 0;
}
