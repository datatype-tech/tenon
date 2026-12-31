#include "joints.h"

static JointFrame frame(const Body* b, PVec point_world, PVec axis, PVec tangent) {
    return (JointFrame){local(b, minus(point_world, point(b->p))), local(b, axis),
                        local(b, tangent)};
}

void port_joint_bind(SharedJoint* j, const Body* a, const Body* b, const TenonJoint* spec) {
    PVec pivot = point(spec->anchor), direction = point(spec->axis);
    bool distance = j->kind == TENON_DISTANCE;
    PVec axis = distance ? pv(1, 0, 0) : direction;
    PVec tangent = cross3(axis, fabs(axis.v[0]) > 0.7 ? pv(0, 1, 0) : pv(1, 0, 0));
    tangent = times(tangent, 1 / sqrt(length2(tangent.v)));
    j->frame[0] = frame(a, pivot, axis, tangent);
    j->frame[1] = frame(b, distance ? direction : pivot, axis, tangent);
}

/** Measure twist after removing the shortest swing between the two joint axes.
 * At the antipode there is no unique swing axis. Use the first tangent as a stable choice. */
JointPose port_joint_pose(const SharedJoint* j, const Body* a, const Body* b) {
    JointPose p = {0};
    p.arm[0] = rotate(a, j->frame[0].anchor);
    p.arm[1] = rotate(b, j->frame[1].anchor);
    p.offset = minus(plus(point(b->p), p.arm[1]), plus(point(a->p), p.arm[0]));
    if (j->kind == TENON_BALL || j->kind == TENON_DISTANCE)
        return p;
    p.axis = rotate(a, j->frame[0].axis);
    p.tangent = rotate(a, j->frame[0].tangent);
    p.side = cross3(p.axis, p.tangent);
    PVec axis = rotate(b, j->frame[1].axis);
    PVec tangent = rotate(b, j->frame[1].tangent);
    PVec normal = cross3(p.axis, axis);
    double sine = sqrt(length2(normal.v)), cosine = bound(dot3(p.axis, axis), -1, 1);
    p.angle = atan2(sine, cosine);
    p.swing = sine > 1e-10 ? times(normal, 1 / sine) : p.tangent;
    PVec parallel = times(p.swing, dot3(tangent, p.swing) * (1 - cosine));
    PVec aligned =
        plus(parallel, minus(times(tangent, cosine), times(cross3(p.swing, tangent), sine)));
    p.twist = atan2(dot3(p.side, aligned), dot3(p.tangent, aligned));
    return p;
}
