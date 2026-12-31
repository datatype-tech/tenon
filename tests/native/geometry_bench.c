#define _POSIX_C_SOURCE 200809L
#include "render/vulkan/gpu.h"
#include "render.h"
#include <stdlib.h>
#include <time.h>

/** Eight terrain patches, 8,192 triangles each. Measure upload, structure construction
 * and synchronization in isolation. No rasterization, shading or image transfer. */
enum { PATCHES = 8, SIDE = 64, FACES = SIDE * SIDE * 2, VERTICES = FACES * 3 };

static void patch(Vertex* vertices, int tag, int generation) {
    for (int y = 0; y < SIDE; ++y)
        for (int x = 0; x < SIDE; ++x)
            for (int n = 0; n < 6; ++n) {
                int u = x + (n == 1 || n == 2 || n == 4);
                int v = y + (n == 2 || n >= 4);
                vertices->position = (Vec4){u + tag * SIDE, v, .01f * (generation + ((u * v) % 7)), 0};
                vertices->normal = (Vec4){0, 0, 1, tag + 1};
                ++vertices;
            }
}

static double now(clockid_t clock) {
    struct timespec t;
    clock_gettime(clock, &t);
    return t.tv_sec + t.tv_nsec * 1e-9;
}

static bool run(Frame* f, int mode, unsigned pass) {
    int key = (int)pass + 100 * mode;
    for (int i = 0; i < PATCHES; ++i) {
        if (pass && (mode == 0 || (mode < 3 && i < PATCHES - 1)))
            continue;
        patch(f->vertices + i * VERTICES, i, mode == 1 ? key % 2 : key);
    }
    double begin = now(CLOCK_MONOTONIC);
    double process = now(CLOCK_PROCESS_CPUTIME_ID);
    if (!acceleration_build(f->gpu, f))
        return false;
    double cpu = now(CLOCK_PROCESS_CPUTIME_ID) - process;
    double elapsed = now(CLOCK_MONOTONIC) - begin;
    if (pass >= 3) {
        static const char* const labels[] = {"fixed", "returning", "one", "all"};
        printf("%s,%u,%.3f,%.3f\n", labels[mode], pass - 3, elapsed * 1000, cpu * 1000);
    }
    return true;
}

int geometry_benchmark(void) {
    int64_t id = tenon_rt_create(1, -1);
    if (id <= 0)
        return id ? 1 : 77;
    Frame* f = rt_frame(id);
    f->capacity = f->triangles = PATCHES * FACES;
    f->vertices = calloc(PATCHES * VERTICES, sizeof(Vertex));
    bool ok = f->vertices != NULL;
    puts("route,pass,ms,cpu_ms");
    for (int mode = 0; ok && mode < 4; ++mode)
        for (unsigned pass = 0; ok && pass < 18; ++pass)
            ok = run(f, mode, pass);
    tenon_rt_destroy(id);
    return ok ? 0 : 1;
}
