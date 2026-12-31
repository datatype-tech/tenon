#include "physics.h"
#include "ground_query.h"
#include <stdio.h>

/** Compare large-grid ray queries with the two triangles that contain
 * each generated point. A yaw in world space prevents axis-aligned shortcuts. */
enum { N = 256, SIDE = N + 1 };

static double value(int x, int z) {
    return (x * 17 + z * 23 + 11 * x * z) % 37 / 48.0 - .5;
}

static double height(double u, double v) {
    int x = (int)u, z = (int)v;
    double a = u - x, b = v - z;
    double l = value(x, z), h = value(x + 1, z + 1);
    if (a >= b)
        return l * (1 - a) + value(x + 1, z) * (a - b) + b * h;
    return l * (1 - b) + value(x, z + 1) * (b - a) + a * h;
}

static double next(uint32_t* state) {
    *state = *state * 1664525u + 1013904223u;
    return (*state >> 8) * (N / 16777216.0);
}

static void count_face(const GroundFace* face, void* user) {
    (void)face;
    ++*(int*)user;
}

/** Bound actual traversal work independently of wall-clock load. */
static bool visits(void) {
    static double samples[SIDE * SIDE];
    TenonGround grid = {
        .cells = N, .extent = {32, .01, 32}, .ux = 1, .vz = 1, .dx = .25, .dz = .25, .y = samples};
    int slant = 0, axis = 0, empty = 0;
    PVec origin = pv(-32, 0, -32), zero = pv(0, 0, 0);
    ground_scan(&grid, origin, pv(64, 0, 64), zero, count_face, &slant);
    ground_scan(&grid, pv(.12, 1, .12), pv(0, -2, 0), zero, count_face, &axis);
    ground_scan(&grid, pv(-32, 1, -32), pv(64, 0, 64), zero, count_face, &empty);
    printf("Heightfield candidates %d diagonal / %d vertical / %d empty / %d total\n", slant, axis,
           empty, N * N * 2);
    return slant <= 6 * N && slant >= 2 * N && axis == 2 && !empty;
}

int test_ground_field(int64_t world) {
    if (!visits() ||
        !tenon_physics_ground_begin(world, N, -1, 3, 1, 38.4, 51.2, -51.2, 38.4, .6, .05))
        return 0;
    for (int j = 0; j <= N; ++j)
        for (int i = 0; i <= N; ++i)
            if (!tenon_physics_ground_add(world, value(i, j)))
                return 0;
    int64_t id = tenon_physics_ground_finish(world);
    if (!id)
        return 0;
    /** Exercise tree-based broad phase, then remove the terrain while the
     * tree is still alive. Other objects occupy disjoint columns. */
    for (int i = 0; i < 36; ++i)
        if (!tenon_physics_create(world, 0, 0, 100 + i, 0, 0, .5, .5, .5, 1, .6, 0))
            return 0;
    uint32_t seed = 20261230;
    double error = 0;
    for (int i = 0; i < 4096; ++i) {
        double u = next(&seed), v = next(&seed);
        double a = (u - 128) * .25, b = (v - 128) * .25;
        double x = -1 + .6 * a - .8 * b, z = 1 + .8 * a + .6 * b;
        double t = tenon_physics_ray(world, x, 8, z, 0, -10, 0, i % 2 - 1);
        double y = height(u, v), diff = fabs(5 - t * 10 - y);
        if (tenon_physics_hit(world) != id || !(diff < .0002)) {
            fprintf(stderr, "ray %d at (%g,%g) expected %g got %g\n", i, u, v, y, 5 - t * 10);
            return 0;
        }
        error = fmax(error, diff);
        if (i % 64)
            continue;
        t = tenon_physics_sweep(world, x, 8, z, 0, -10, 0, .04, .09, 0, 0);
        if (t < 0 || tenon_physics_hit(world) != id || 5 - t * 10 < y - .00001 ||
            tenon_physics_contact(world, 1) < .1)
            return 0;
    }
    printf("4096 height samples, max error %.9g m\n", error);
    return tenon_physics_destroy(world, id) && tenon_physics_ray(world, 0, 8, 0, 0, -10, 0, 0) < 0;
}
