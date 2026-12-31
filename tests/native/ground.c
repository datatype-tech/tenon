#include "physics.h"
#include <math.h>
#include <stdio.h>
#include <stdlib.h>

#define CHECK(test)                                                                                \
    do {                                                                                           \
        if (!(test)) {                                                                             \
            fprintf(stderr, "Line %d failed %s\n", __LINE__, #test);                               \
            exit(1);                                                                               \
        }                                                                                          \
    } while (0)

static void near(double actual, double expected, double error) {
    if (!(fabs(actual - expected) < error)) {
        fprintf(stderr, "got %.12f, expected %.12f within %.9f\n", actual, expected, error);
        exit(1);
    }
}

/** Hit the same signed spans as a mirrored parent with a quarter turn. */
static void hillside(int64_t w) {
    CHECK(tenon_physics_ground_begin(w, 16, 3, 2, -1, 0, 8, 16, 0, .6, 0));
    for (int j = 0; j <= 16; j++)
        for (int i = 0; i <= 16; i++)
            CHECK(tenon_physics_ground_add(w, (i - 8) * .125));
    int64_t hill = tenon_physics_ground_finish(w);
    CHECK(hill > 0);
    CHECK(!tenon_physics_place(w, hill, 0, 0, 0, 0, 0, 0, 1));
    CHECK(!tenon_physics_velocity(w, hill, 0, 0, 0, 0, 0, 0));
    near(tenon_physics_ray(w, 3, 8, 1, 0, -10, 0, 0), .55, 1e-6);
    CHECK(tenon_physics_hit(w) == hill);
    near(tenon_physics_ray(w, 2, 8, -1, 2, -10, 2, 0), 6 / 10.5, 1e-6);
    CHECK(tenon_physics_ray(w, 3, 8, 3.01, 0, -10, 0, -1) < 0);
    CHECK(tenon_physics_ray(w, 3, 8, 1, 0, -10, 0, 1) < 0);
    double slope = sqrt(1.0625), offset = .25 * (slope - 1);
    near(tenon_physics_sweep(w, 3, 8, 1, 0, -10, 0, .25, 1.8, 0, 0), (.55 - offset / 10), 1e-7);
    CHECK(tenon_physics_hit(w) == hill);
    near(tenon_physics_contact(w, 1), 1 / slope, 1e-6);
    near(tenon_physics_contact(w, 2), -.25 / slope, 1e-6);
    CHECK(tenon_physics_sweep(w, 3, 8, 1, 0, -10, 0, .25, 1.8, 0, hill) < 0);
    CHECK(tenon_physics_sweep(w, 3, 2.45, 1, 0, 0, 0, .25, 1.8, 0, 0) == 0);
    near(tenon_physics_contact(w, 3), (.05 + offset) / slope, 1e-6);
    CHECK(tenon_physics_destroy(w, hill));
    CHECK(tenon_physics_ray(w, 3, 8, 1, 0, -10, 0, -1) < 0);
    CHECK(!tenon_physics_hit(w));
}

/** A noncoplanar cell exposes accidental flips of the diagonal. */
static void ridge(int64_t w) {
    CHECK(tenon_physics_ground_begin(w, 1, 0, 0, 0, 2, 0, 0, 2, .5, 0));
    for (int i = 0; i < 4; i++)
        CHECK(tenon_physics_ground_add(w, i == 3 ? 1 : 0));
    int64_t id = tenon_physics_ground_finish(w);
    CHECK(id > 0);
    near(tenon_physics_ray(w, 0, 2, 0, 0, -2, 0, 0), .75, 1e-6);
    near(tenon_physics_ray(w, -.5, 2, .5, 0, -2, 0, 0), .875, 1e-6);
    near(tenon_physics_ray(w, .5, 2, -.5, 0, -2, 0, 0), .875, 1e-6);
    CHECK(tenon_physics_destroy(w, id));
}

static void bodies(int64_t w) {
    CHECK(tenon_physics_ground_begin(w, 64, 0, 0, 0, 16, 0, 0, 16, .7, 0));
    for (int i = 0; i < 65 * 65; ++i)
        CHECK(tenon_physics_ground_add(w, 0));
    int64_t floor = tenon_physics_ground_finish(w);
    CHECK(floor > 0);
    CHECK(tenon_physics_sweep(w, -6, 0, -.04, 12, 0, .02, .25, 1.8, 0, 0) < 0);
    CHECK(tenon_physics_sweep(w, -6, .1, -.04, 12, 0, .02, .25, 1.8, 0, 0) < 0);
    for (int shape = 0; shape <= 2; ++shape) {
        double r = shape ? .18 : .64;
        double rest = shape == 0 ? .28 : .18;
        int64_t id = tenon_physics_create(w, shape, 1, .31, 3.25, .1, r, .56, .64, 1, .6, 0);
        CHECK(id > 0);
        for (int i = 0; i < 240; ++i)
            CHECK(tenon_physics_step(w, 1. / 120, 1));
        double y = tenon_physics_read(w, id, 1);
        /** An unconstrained capsule can tip. Measure its actual support height. */
        if (shape == 2) {
            double x = tenon_physics_read(w, id, 3), z = tenon_physics_read(w, id, 5);
            rest += .28 * fabs(1 - 2 * (x * x + z * z));
        }
        printf("shape %d settled at %.7f\n", shape, y);
        near(y, rest, .025);
        CHECK(tenon_physics_destroy(w, id));
        id = tenon_physics_create(w, shape, 1, 1.03, 4, .1, .05, .1, .1, 1, .6, 0);
        CHECK(tenon_physics_velocity(w, id, 0, -290, 0, 0, 0, 0));
        CHECK(tenon_physics_step(w, .13, 1));
        CHECK(tenon_physics_read(w, id, 1) > -.005);
        CHECK(tenon_physics_destroy(w, id));
    }
    CHECK(tenon_physics_destroy(w, floor));
}

static void invalid(int64_t w) {
    CHECK(!tenon_physics_ground_begin(w, 257, 0, 0, 0, 1, 0, 0, 1, 1, 0));
    CHECK(!tenon_physics_ground_begin(w, 8, 0, 0, 0, 1, 0, .5, 1, 1, 0));
    CHECK(tenon_physics_ground_begin(w, 8, 0, 0, 0, 1, 0, 0, 1, 1, 0));
    CHECK(tenon_physics_ground_add(w, 0));
    CHECK(!tenon_physics_ground_finish(w));
    CHECK(tenon_physics_ground_begin(w, 8, 0, 0, 0, 1, 0, 0, 1, 1, 0));
    CHECK(!tenon_physics_ground_add(w, NAN));
    CHECK(!tenon_physics_ground_finish(w));
    CHECK(tenon_physics_ground_begin(w, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0));
    for (int i = 0; i < 4; i++)
        CHECK(tenon_physics_ground_add(w, 0));
    CHECK(!tenon_physics_ground_add(w, 0));
    CHECK(!tenon_physics_ground_finish(w));
}

int test_ground_field(int64_t world);

int main(void) {
    int modes = 1;
#ifdef TEST_JOLT
    modes++;
#endif
    for (int mode = 1; mode <= modes; ++mode) {
        printf("backend %d\n", mode);
        int64_t w = tenon_physics_open_backend(mode, 0, -9.81, 0);
        CHECK(w > 0);
        invalid(w);
        hillside(w);
        ridge(w);
        bodies(w);
        CHECK(test_ground_field(w));
        CHECK(tenon_physics_ground_begin(w, 8, 0, 0, 0, 1, 0, 0, 1, 1, 0));
        tenon_physics_close(w);
        CHECK(!tenon_physics_ground_add(w, 0));
        CHECK(!tenon_physics_ground_finish(w));
    }
    return 0;
}
