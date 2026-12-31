#define _POSIX_C_SOURCE 200809L
#include "render/vulkan/geometry.h"
#include "rays.h"
#include "render.h"
#include <math.h>
#include <stdlib.h>
#include <string.h>

enum { SIDE = 16, FACES = SIDE * SIDE * 2, WIDTH = 37, HEIGHT = 29 };
#define REQUIRE(x) do { if (!(x)) { fprintf(stderr, "%d: %s\n", __LINE__, #x); return false; } } while (0)

/** Sheets overlap in screen space at different depths. Any-hit must index the current
 * sheet's mask even when its BLAS moved to a new instance or came from a retired region. */
static bool sheet(int64_t id, int material, int object, double z) {
    for (int y = 0; y < SIDE; ++y)
        for (int x = 0; x < SIDE; ++x) {
            const double a = (x - SIDE / 2) * .25, b = (y - SIDE / 2) * .25;
            const double c = a + .25, d = b + .25;
            REQUIRE(tenon_rt_triangle(id, material, object, a, b, z, c, b, z, c, d, z, 0, 0, 1,
                                      0, 0, 1, 0, 0, 1, a, b, z, c, b, z, c, d, z) == 1);
            REQUIRE(tenon_rt_triangle(id, material, object, a, b, z, c, d, z, a, d, z, 0, 0, 1,
                                      0, 0, 1, 0, 0, 1, a, b, z, c, d, z, a, d, z) == 1);
        }
    return true;
}

static const char* route[] = {"012", "012", "201", "31", "02", "12", "0123", "0123", "0123"};
static const int cached[] = {3, 0, 0, 1, 0, 0, 0, 1, 0};
static const int limited[] = {3, 0, 0, 1, 2, 1, 2, 1, 1};
enum { STEPS = sizeof(route) / sizeof(*route) };
static Pixel expected[STEPS][WIDTH * HEIGHT];

static bool trace(int64_t id, unsigned step, int mode) {
    REQUIRE(tenon_rt_clear(id) && tenon_rt_reset_history(id));
    REQUIRE(tenon_rt_camera(id, 1, 0, 0, 2, 1, 0, 0, 0, .8, 0, 0, 0, -1, 0, 2, .5, 10));
    const char* order = route[step];
    unsigned n = strlen(order);
    int nearest = -1, object = 0;
    Frame* f = rt_frame(id);
    Gpu* g = f->gpu;
    for (unsigned i = 0; i < n; ++i) {
        int layer = order[i] - '0';
        int tag = 100 * (step + 1) + i;
        REQUIRE(tenon_rt_material(id, .6, .3, .2, 0, .5, 0, 1.5, layer * .25, i * .1, .2, 0,
                                  1, 0, 0, 0, 0) == (int)i);
        if (layer == 2 && step != 1) {
            f->scene.materials[i].maps[0].flags = MAP_MASK;
            f->scene.mapping[i][0].rotation_mask = (Vec4){1, 0, .5, 0};
            f->masked = true;
        } else if (layer > nearest) {
            object = tag;
            nearest = layer;
        }
        REQUIRE(sheet(id, i, tag, layer * .25));
    }
    /** One coordinate not sampled by the candidate key. The full comparison must reject it. */
    if (step == 7)
        f->vertices[1].position.x += .01f;
    REQUIRE(tenon_rt_begin(id, WIDTH, HEIGHT, 1, 1, 0, 3, 0, 0) == 2);
    REQUIRE(tenon_rt_dispatch(id, 0) && tenon_rays_finish(id, 1));
    GeometryStats s = g->stats;
    fprintf(stderr, "mode=%d step=%u built=%u reused=%u inactive=%llu top=%d\n", mode, step,
            s.built, s.reused, (unsigned long long)s.inactive, s.same);
    if (!mode) {
        REQUIRE(s.built == 1 && !s.reused && !s.same);
        memcpy(expected[step], f->pixels, sizeof(expected[step]));
    } else {
        unsigned builds = mode == 1 ? cached[step] : limited[step];
        REQUIRE(s.instances == n && s.built == builds && s.reused == n - builds);
        REQUIRE(s.built_faces == builds * FACES && s.reused_faces == FACES * s.reused);
        REQUIRE(s.same == (step == 1));
        REQUIRE(mode != 2 || !s.inactive);
        REQUIRE(mode != 1 || step != 3 || s.inactive);
        REQUIRE(!memcmp(expected[step], f->pixels, sizeof(expected[step])));
    }
    for (int i = 0; i < WIDTH * HEIGHT; ++i) {
        Pixel p = f->pixels[i];
        REQUIRE(p.motion_id.z == object && fabs(p.color_depth.w - (2 - .25 * nearest)) < 1e-5);
    }
    return true;
}

/** Force full-scene deformation, then touch a single sheet to resume partitions early. */
static bool deformation(int64_t id) {
    Frame* f = rt_frame(id);
    Gpu* g = f->gpu;
    unsigned updates = 0;
    for (unsigned step = 1; step <= 19; ++step) {
        unsigned count = step == 19 ? FACES : f->triangles;
        for (unsigned i = 0; i < count * 3; ++i)
            f->vertices[i].position.z += .015625f;
        f->dirty = true;
        REQUIRE(tenon_rt_reset_history(id));
        REQUIRE(tenon_rt_begin(id, WIDTH, HEIGHT, 1, 1, 0, 3, 0, 0) == 2);
        REQUIRE(tenon_rt_dispatch(id, 0) && tenon_rays_finish(id, 1));
        REQUIRE(!!g->geometry == (step <= 2 || step == 19));
        updates += g->stats.refit;
        float depth = 1.25f - (step == 19 ? 18 : step) * .015625f;
        for (int i = 0; i < WIDTH * HEIGHT; ++i)
            REQUIRE(fabsf(f->pixels[i].color_depth.w - depth) < 1e-5f);
    }
    REQUIRE(updates == 14 && !g->single_frames);
    return true;
}

int geometry_benchmark(void);

int main(int argc, char** argv) {
    if (argc == 2 && !strcmp(argv[1], "--benchmark"))
        return geometry_benchmark();
    for (int mode = 0; mode < 3; ++mode) {
        setenv("TENON_SINGLE_BLAS", mode ? "0" : "1", 1);
        setenv("TENON_BLAS_CACHE_MIB", mode == 2 ? "0" : "24", 1);
        int64_t id = tenon_rt_create(1, -1);
        if (id <= 0)
            return id ? 1 : 77;
        bool ok = true;
        for (unsigned i = 0; ok && i < STEPS; ++i)
            ok = trace(id, i, mode);
        if (ok && mode == 1)
            ok = deformation(id);
        tenon_rt_destroy(id);
        if (!ok)
            return 1;
    }
    return 0;
}
