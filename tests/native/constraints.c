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

/** Exercise all simultaneous rows, including an active servo at a travel stop. */
static void cycle(int mode) {
    int64_t w = tenon_physics_open_backend(mode, 0, -9.81, 0);
    CHECK(w);
    int64_t base = tenon_physics_create(w, 0, 0, 0, 0, 0, 1, 1, 1, 0, 0.4, 0.1);
    int64_t previous = base;
    int64_t link[96], bodies[96];
    for (int i = 0; i < 96; ++i) {
        int kind = i % 6;
        int64_t id = tenon_physics_create(w, i % 3, 1, i, 1, 0, 0.08, 0.28, 0.14, 1, 0.5, 0);
        CHECK(id > 0);
        bodies[i] = id;
        link[i] = tenon_physics_joint(w, previous, id, kind, 0, i - 0.5, 1, 0, kind == 4 ? i : 0, 1,
                                      0, kind == 4 ? 0 : -0.5, 0.5, 0.3);
        CHECK(link[i] > 0);
        if (kind == 2 || kind == 3)
            CHECK(tenon_physics_drive(w, link[i], 2, 2, 0.6, 2.5, 0.7));
        previous = id;
    }
    CHECK(!tenon_physics_joint(w, base, previous, 5, 0, 0, 0, 0, NAN, 0, 1, 0, 1, 1));
    CHECK(!tenon_physics_joint(w, base, previous, 3, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1));
    CHECK(!tenon_physics_drive(w, link[2], 2, INFINITY, 0.6, 2.5, 0.7));
    for (int i = 0; i < 96; i += 4) {
        CHECK(tenon_physics_step(w, 1.0 / 120, 2));
        CHECK(tenon_physics_destroy(w, bodies[i]));
        CHECK(!tenon_physics_unlink(w, link[i]));
        CHECK(isnan(tenon_physics_joint_read(w, link[i + 1], 0)));
        CHECK(isfinite(tenon_physics_joint_read(w, link[i + 2], 1)));
        CHECK(tenon_physics_unlink(w, link[i + 3]));
        CHECK(!tenon_physics_unlink(w, link[i + 3]));
    }
    tenon_physics_close(w);
    CHECK(!tenon_physics_unlink(w, link[2]) && isnan(tenon_physics_joint_read(w, link[2], 1)));
}

/** Exhaust the public allocation limit with repeated pairs and then compact every slot. */
static void capacity(void) {
    int64_t w = tenon_physics_open_backend(1, 0, 0, 0);
    int64_t a = tenon_physics_create(w, 1, 0, 0, 0, 0, 0.5, 0, 0, 0, 0.2, 0);
    int64_t b = tenon_physics_create(w, 1, 1, 0.1, 0, 0, 0.5, 0, 0, 1, 0.2, 0);
    for (int i = 0; i <= 4096; i++) {
        int64_t key = tenon_physics_joint(w, a, b, 0, i & 1, 0, 0, 0, 1, 0, 0, 0, 0, 0);
        CHECK(i == 4096 ? key == 0 : key == i + 1);
    }
    CHECK(tenon_physics_step(w, 0.02, 1));
    CHECK(tenon_physics_destroy(w, a) && isnan(tenon_physics_joint_read(w, 1, 0)));
    CHECK(tenon_physics_step(w, 0.02, 1));
    tenon_physics_close(w);
}

int main(void) {
    capacity();
    for (int i = 0; i < 3; i++) {
        cycle(1);
#ifdef TEST_JOLT
        cycle(2);
#endif
    }
    puts("Joint allocation, invalid inputs, active motors, compaction and cleanup OK");
}
