#include "physics/ground.h"
#include "body.h"

/** Ground is immutable after publication. A failed upload never exposes a
 * partial shape to queries, stepping, or the other bodies in this world. */
int32_t tenon_physics_ground_begin(int64_t id, int32_t cells, double x, double y, double z,
                                   double xx, double xz, double zx, double zz, double friction,
                                   double bounce) {
    TenonGround** slot = tenon_ground_slot(id);
    if (!slot)
        return 0;
    free(*slot);
    *slot = NULL;
    if (cells < 1 || cells > 256 || !valid3(x, y, z) ||
        !(friction >= 0 && friction <= 10 && bounce >= 0 && bounce <= 1))
        return 0;
    double w = sqrt(xx * xx + xz * xz), d = sqrt(zx * zx + zz * zz);
    if (!(w >= cells * 1e-5 && d >= cells * 1e-5 && w <= 1e6 && d <= 1e6 &&
          fabs(xx * zx + xz * zz) <= 1e-9 * w * d))
        return 0;
    double ex = (fabs(xx) + fabs(zx)) * 0.5, ez = (fabs(xz) + fabs(zz)) * 0.5;
    if (fabs(x) + ex > 1e6 || fabs(z) + ez > 1e6)
        return 0;
    int n = cells + 1;
    TenonGround* g = malloc(sizeof(*g) + n * n * sizeof(double));
    if (!g)
        return 0;
    *g = (TenonGround){.cells = cells,
                       .origin = {x, y, z},
                       .extent = {ex, 1e-5, ez},
                       .ux = xx / w,
                       .uz = xz / w,
                       .vx = zx / d,
                       .vz = zz / d,
                       .dx = w / cells,
                       .dz = d / cells,
                       .friction = friction,
                       .bounce = bounce,
                       .y = (double*)(g + 1)};
    *slot = g;
    return 1;
}

int32_t tenon_physics_ground_add(int64_t id, double y) {
    TenonGround** slot = tenon_ground_slot(id);
    TenonGround* g = slot ? *slot : NULL;
    if (!g)
        return 0;
    int n = g->cells + 1;
    if (g->count >= n * n || !(fabs(y + g->origin[1]) <= 1e6)) {
        free(g);
        *slot = NULL;
        return 0;
    }
    g->extent[1] = fmax(g->extent[1], fabs(y) + 1e-5);
    g->y[g->count++] = y;
    return 1;
}

int64_t tenon_physics_ground_finish(int64_t id) {
    TenonGround** slot = tenon_ground_slot(id);
    TenonGround* g = slot ? *slot : NULL;
    if (!g)
        return 0;
    *slot = NULL;
    int n = g->cells + 1;
    int64_t key = g->count == n * n ? tenon_ground_attach(id, g) : 0;
    if (!key)
        free(g);
    return key;
}
