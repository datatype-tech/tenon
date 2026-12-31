#ifndef TENON_PORTABLE_JOINTS_H
#define TENON_PORTABLE_JOINTS_H
#include "contact.h"
#include "physics/solver.h"

typedef struct {
    PVec anchor, axis, tangent;
} JointFrame;
typedef struct {
    PVec axis, arm[2], response[2];
    double mass, desired, softness, applied, lower, upper;
    bool linear;
} JointRow;
typedef struct {
    int64_t key;
    int index[2], kind, mode;
    bool suppress;
    JointFrame frame[2];
    double low, high, cone, target, cap, hz, damping, reaction;
    int count;
    JointRow rows[8];
    double previous[8];
} SharedJoint;
typedef struct JointBook {
    SharedJoint* links;
    int count, capacity, skipped;
    bool changed, driven;
    double dt;
    uint32_t pairs[TENON_JOINT_CAP];
} JointBook;

typedef struct {
    PVec arm[2], axis, tangent, side, offset, swing;
    double angle, twist;
} JointPose;

void port_joint_detach(Space* w, int index);
void port_joint_close(Space* w);
bool port_joint_skip(const Space* w, const Body* a, const Body* b);
void port_joint_bind(SharedJoint* j, const Body* a, const Body* b, const TenonJoint* spec);
JointPose port_joint_pose(const SharedJoint* j, const Body* a, const Body* b);
void port_joint_prepare(SharedJoint* j, Body* a, Body* b, double dt);
void port_joint_step(Space* w, double dt);
void port_joint_project(Space* w);
void port_joint_roots(Space* w);
#endif
