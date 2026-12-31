#include "motion.h"
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>

#define CHECK(test)                                                                                \
    do {                                                                                           \
        if (!(test)) {                                                                             \
            fprintf(stderr, "pose_solver.c %d: %s\n", __LINE__, #test);                            \
            exit(1);                                                                               \
        }                                                                                          \
    } while (0)

static const double pi = 3.141592653589793;
static void limb(int parent, double x, double y, double z) {
    CHECK(tenon_motion_limb(parent,x,y,z,0,0,0,1,0,pi));
}

static void pin(int node, double x, double y, double z) {
    CHECK(tenon_motion_pin(node,x,y,z,1,0,0,0,0,1));
}

/** Two hands reach forward while the feet remain planted. The four paths
 * share a pelvis, and the orientation of each terminal joint is preserved. */
static int reach(double travel, double z, int reverse, double* pose) {
    CHECK(tenon_motion_start(40,travel,.15,1e-6));
    CHECK(tenon_motion_limb(-1,0,0,0,0,0,0,1,0,1.1));
    for (int i = 0; i < 4; i++) {
        int side = i % 2 ? 1 : -1;
        limb(0, side * .2, i < 2 ? .4 : 0, 0);
        limb(3 * i + 1, i < 2 ? .4 * side : 0, i < 2 ? 0 : -.5, 0);
        limb(3 * i + 2, i < 2 ? .3 * side : 0, i < 2 ? 0 : -.5, 0);
    }
    for (int k = 0; k < 4; k++) {
        int i = reverse ? 3 - k : k;
        int side = i % 2 ? 1 : -1;
        if (i < 2)
            pin(3 * i + 3, .77 * side, .72, z);
        else
            pin(3 * i + 3, .2 * side, -1, 0);
    }
    int n = tenon_motion_fit();
    CHECK(n>=0 && n<=40);
    for (int i = 0; i < 4; i++)
        CHECK(tenon_motion_gap(i)<(travel ? 1e-6 : 2e-5));
    CHECK(isnan(tenon_motion_gap(-1)) && isnan(tenon_motion_gap(4)));
    for (int i = 0; i < 13; i++) {
        double d = 0;
        for (int k = 0; k < 7; k++) {
            double x = tenon_motion_result(i, k);
            pose[7 * i + k] = x;
            CHECK(isfinite(x));
            if (k >= 3)
                d += x * x;
        }
        CHECK(fabs(d-1)<1e-11);
        if (i > 0) {
            int part = (i - 1) % 3;
            double len = hypot(pose[7 * i], pose[7 * i + 1]);
            double expected = part == 0   ? (i < 7 ? hypot(.2, .4) : .2)
                              : i >= 7    ? .5
                              : part == 1 ? .4
                                          : .3;
            CHECK(fabs(len-expected)<1e-12 && pose[7*i+2]==0);
        }
    }
    CHECK(hypot(hypot(pose[0],pose[1]),pose[2])<=travel+1e-12);
    return n;
}

static void limits(void) {
    CHECK(tenon_motion_start(24,0,0,.0001));
    CHECK(tenon_motion_limb(-1,0,0,0,0,0,0,1,0,.24));
    limb(0, 1, 0, 0);
    pin(1, 0, 1, 0);
    CHECK(tenon_motion_fit()>0);
    CHECK(fabs(tenon_motion_result(0,5)-sin(.12))<1e-9);
    CHECK(fabs(tenon_motion_result(1,5)+sin(.12))<1e-9);
    CHECK(fabs(tenon_motion_gap(0)-sqrt(2-2*sin(.24)))<1e-9);

    CHECK(tenon_motion_start(24,.12,.4,1e-6));
    CHECK(tenon_motion_limb(-1,0,0,0,0,0,0,1,1,pi));
    limb(0, 1, 0, 0);
    pin(1, 1, 10, 0);
    CHECK(tenon_motion_fit()>0);
    CHECK(fabs(tenon_motion_result(0,1)-.12)<1e-10);
    CHECK(tenon_motion_result(0,6)==1);
    CHECK(fabs(tenon_motion_gap(0)-9.88)<1e-10);
}

static void folding(void) {
    for (int sign = -1; sign <= 1; sign += 2) {
        CHECK(tenon_motion_start(16,0,0,.00001));
        limb(-1, 0, 0, 0);
        limb(0, 1, 0, 0);
        limb(1, 1, 0, 0);
        CHECK(tenon_motion_pin(2,1,0,0,1,1,0,sign,0,0));
        CHECK(tenon_motion_fit()>=0);
        CHECK(tenon_motion_gap(0)<1e-9);
        CHECK(fabs(tenon_motion_result(0,5)-.5*sign)<1e-9);
    }
}

/** A collinear, opposite goal has zero linearized rotation response. */
static void reverse(void) {
    for (int n = 1; n <= 2; n++) {
        CHECK(tenon_motion_start(32,0,0,1e-7));
        limb(-1, 0, 0, 0);
        for (int i = 0; i < n; i++)
            limb(i, 1, 0, 0);
        pin(n, -n, 0, 0);
        CHECK(tenon_motion_fit()>=0);
        CHECK(tenon_motion_gap(0)<1e-9);
        CHECK(fabs(tenon_motion_result(n,6))<1e-10);
    }
}

static void reject(void) {
    CHECK(!tenon_motion_start(65,0,0,.001));
    CHECK(!tenon_motion_start(1,NAN,0,.001));
    CHECK(tenon_motion_start(20,0,0,.001));
    CHECK(!tenon_motion_limb(0,0,0,0,0,0,0,1,0,pi));
    CHECK(tenon_motion_fit()==-1);
    CHECK(isnan(tenon_motion_result(0,6)));
    CHECK(tenon_motion_start(20,0,0,.001));
    limb(-1, 0, 0, 0);
    limb(0, 1, 0, 0);
    pin(1, 0, 0, 0);
    CHECK(!tenon_motion_pin(1,1,1,1,1,0,0,0,0,0));
    CHECK(tenon_motion_fit()==-1);
    CHECK(tenon_motion_start(20,0,0,.001));
    limb(-1, 0, 0, 0);
    limb(0, 1, 0, 0);
    limb(1, 0, 1, 0);
    pin(2, 0, 1, 1);
    pin(1, 0, 1, 0);
    CHECK(tenon_motion_fit()==-1);
}

int main(void) {
    double a[91], b[91];
    reach(0, .28, 0, a);
    int passes = reach(.3, .28, 0, a);
    CHECK(passes==reach(.3,.28,1,b));
    for (int i = 0; i < 91; i++)
        CHECK(fabs(a[i]-b[i])<1e-9);
    limits();
    folding();
    reverse();
    reject();
    clock_t start = clock();
    for (int i = 0; i < 2000; i++)
        reach(.3, .19 + i % 100 * .00095, i % 2, a);
    double us = (clock() - start) * 500.0 / CLOCKS_PER_SEC;
    printf("Four effectors, %d iterations, 2000 poses with checks %.3f us/pose\n", passes, us);
    return 0;
}
