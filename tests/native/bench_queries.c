/** Replay identical short, local queries against either physics library.
 * Output includes a checksum of every hit id, fraction, normal and depth. */
#include "physics.h"
#include <inttypes.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

static uint32_t seed;
static double random_unit(void) {
    seed = 1664525u * seed + 1013904223u;
    return seed / 4294967296.0;
}

static uint64_t fold(uint64_t hash, double sample) {
    uint64_t bits;
    memcpy(&bits, &sample, sizeof bits);
    return (hash ^ bits) * UINT64_C(1099511628211);
}

static double seconds(void) {
    struct timespec now;
    clock_gettime(CLOCK_THREAD_CPUTIME_ID, &now);
    return now.tv_sec + now.tv_nsec * 1e-9;
}

static int make_scene(int64_t id, int side) {
    seed = 1000;
    for (int i = 0; i < side * side; ++i) {
        int kind = i % 3, motion = i % 43 == 41 ? 2 : 0;
        double x = i % side * 3.0, z = i / side * 3.0;
        double a = random_unit() * 3.14159;
        int64_t key =
            tenon_physics_create(id, kind, motion, x, 1, z, kind ? 0.48 : 1.5, 1.8, 1.1, 1, .5, 0);
        if (!key || !tenon_physics_place(id, key, x, 1, z, 0, sin(a), 0, cos(a)))
            return 0;
    }
    return 1;
}

int main(int argc, char** argv) {
    if (argc != 4)
        return 2;
    int side = atoi(argv[1]), count = atoi(argv[2]), repeats = atoi(argv[3]);
    if (side < 1 || side > 64 || count < 1 || repeats < 1)
        return 2;
    int64_t world = tenon_physics_open_backend(1, 0, 0, 0);
    if (!world || !make_scene(world, side))
        return 1;
    double started = seconds();
    tenon_physics_ray(world, 1, 1, 1, 4, 0, 4, 0);
    printf("build %d %.6f\n", side * side, (seconds() - started) * 1e3);
    for (int round = 0; round < repeats; ++round)
        for (int type = 0; type < 3; ++type) {
            uint64_t hash = 17;
            int hits = 0;
            seed = 2913;
            started = seconds();
            for (int i = 0; i < count; ++i) {
                double x = (random_unit() * side - 0.5) * 3, z = (random_unit() * side - 0.5) * 3;
                double dx = random_unit() * 2 - 1, dz = random_unit() * 2 - 1;
                double t = type == 0 ? tenon_physics_ray(world, x, 1, z, dx * 5, 0, dz * 5, 0)
                                     : tenon_physics_sweep(world, x, 0, z, dx * .12, 0, dz * .12,
                                                           .3, 1.78, type == 1 ? 0 : -1, 0);
                hash = fold(hash, t);
                hash = fold(hash, (double)tenon_physics_hit(world));
                if (t >= 0) {
                    ++hits;
                    if (type)
                        for (int j = 0; j < 4; ++j)
                            hash = fold(hash, tenon_physics_contact(world, j));
                }
            }
            printf("%s %d %d %d %016" PRIx64 " %.6f\n",
                   type == 0   ? "sight"
                   : type == 1 ? "sweep"
                               : "mixed",
                   side * side, count, hits, hash, (seconds() - started) * 1e6 / count);
        }
    tenon_physics_close(world);
    return 0;
}
