#include "motion.h"
#include "assets/pose_axes.h"
#include <stdio.h>
#include <stdlib.h>

#define VERIFY(expr)                                                                               \
    do {                                                                                           \
        if (!(expr)) {                                                                             \
            fprintf(stderr, "axis test %d: %s\n", __LINE__, #expr);                                \
            exit(1);                                                                               \
        }                                                                                          \
    } while (0)

static const ArmVec zero = {0}, x = {1, 0, 0}, y = {0, 1, 0};
static const ArmQuat identity = {{0}, 1};
static const double pi = 3.141592653589793;

static void start(void) {
    VERIFY(tenon_motion_start(60, 0, 0, 1e-7));
}

static void limb(int parent, ArmVec v, ArmQuat q, double angle) {
    VERIFY(tenon_motion_limb(parent, v.x, v.y, v.z, q.v.x, q.v.y, q.v.z, q.w, 0, angle));
}

static void pin(int index, ArmVec target, bool lock) {
    VERIFY(tenon_motion_pin(index, target.x, target.y, target.z, 1, 0, 0, 0, 0, lock));
}

static ArmVec result(int node, ArmQuat base) {
    ArmQuat q = {
        {tenon_motion_result(node, 3), tenon_motion_result(node, 4), tenon_motion_result(node, 5)},
        tenon_motion_result(node, 6)};
    VERIFY(fabs(dot(q.v, q.v) + q.w*q.w - 1) < 1e-10);
    return axis_value(base, q);
}

/** Compare each Jacobian column against a central difference, including the Taylor branch. */
static void derivative(void) {
    ArmQuat basis = delta((ArmVec){-.7, .35, 1.8});
    for (int i = 0; i <= 40; ++i) {
        double t = i == 1 ? 1e-7 : i * pi / 40;
        ArmVec v = scale(unit((ArmVec){.62, .22, -1}), t);
        for (int k = 0; k < 3; ++k) {
            ArmVec h = scale((ArmVec){k == 0, k == 1, k == 2}, 1e-6);
            ArmQuat a = product(basis, delta(add(v, h)));
            ArmQuat b = product(basis, delta(sub(v, h)));
            ArmVec diff = scale(logarithm(product(a, conjugate(b))), 5e5);
            VERIFY(norm(sub(axis_velocity(basis,v,k), diff)) < 1e-8);
        }
    }
}

/** The reachable rotation is local to the animated input, even when its parent
 * is rotated. A locked end has an independent, tighter rotation interval. */
static void hinge(double goal, double lo, double hi, double angle, double expected) {
    ArmQuat parent = delta((ArmVec){.5, -.21, .33});
    ArmQuat base = delta((ArmVec){1.2, .1, -.1});
    start();
    limb(-1, zero, parent, 0);
    limb(0, zero, base, angle);
    VERIFY(tenon_motion_axes(1, 0,0,lo,0,0,hi));
    limb(1, x, identity, pi);
    VERIFY(tenon_motion_axes(2, 0,0,-.2,0,0,.2));
    ArmQuat turn = delta((ArmVec){0, 0, goal});
    pin(2, rotate(product(product(parent, base), turn), x), true);
    VERIFY(tenon_motion_fit() >= 0);
    ArmVec v = result(1, base);
    VERIFY(norm(sub(v,(ArmVec){0,0,expected})) < 1e-6);
    VERIFY(norm(result(2,identity)) <= .200000001);
    VERIFY(fabs(tenon_motion_gap(0)-2*fabs(sin((expected-goal)*.5))) < 1e-6);
}

/** Two simultaneous pins determine the full rotation. */
static void shared(ArmVec wanted) {
    ArmQuat base = delta((ArmVec){.54, -.78, .39});
    ArmQuat pose = product(base, delta(wanted));
    start();
    limb(-1, zero, base, pi);
    VERIFY(tenon_motion_axes(0,-.5,-.6,0,.6,0,1));
    limb(0, x, identity, pi);
    limb(0, y, identity, pi);
    pin(1, rotate(pose, x), false);
    pin(2, rotate(pose, y), false);
    VERIFY(tenon_motion_fit() >= 0);
    VERIFY(norm(sub(result(0,base),wanted)) < 1e-6);
    VERIFY(tenon_motion_gap(0) < 1e-6 && tenon_motion_gap(1) < 1e-6);
}

static void invalid(void) {
    start();
    VERIFY(!tenon_motion_axes(0,0,0,0,0,0,0));
    start();
    limb(-1, zero, identity, pi);
    VERIFY(!tenon_motion_axes(0,0,.01,0,0,.02,0));
    start();
    limb(-1, zero, identity, pi);
    VERIFY(!tenon_motion_axes(0,-4,0,0,0,0,0));
    start();
    limb(-1, zero, identity, pi);
    VERIFY(!tenon_motion_axes(0,0,0,0,NAN,0,0));
    start();
    limb(-1, zero, identity, pi);
    VERIFY(tenon_motion_axes(0,0,0,0,0,0,0));
    VERIFY(!tenon_motion_axes(0,0,0,0,0,0,0) && tenon_motion_fit()==-1);
    start();
    limb(-1, zero, identity, pi);
    limb(0, x, identity, pi);
    pin(1, y, false);
    VERIFY(!tenon_motion_axes(0,0,0,0,0,0,0));
}

int main(void) {
    derivative();
    invalid();
    hinge(.75, 0, 1, pi, .75);
    hinge(-.6, 0, 1, pi, 0);
    hinge(.8, -.5, .4, pi, .4);
    hinge(-.88, -.7, .4, .3, -.3);
    hinge(1.4, 0, 0, pi, 0);
    hinge(pi, 0, pi, pi, pi);
    hinge(pi, -pi, 0, pi, -pi);
    hinge(-2.9, 0, 2.7, pi, 2.7);
    for (int i = 0; i < 50; ++i)
        shared((ArmVec){.4 * cos(i * .4), -.25 * (1 + sin(.6 * i)), .02 * i});
    puts("123 derivative checks, 8 hinges, 50 shared poses");
    return 0;
}
