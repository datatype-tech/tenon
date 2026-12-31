#include "compute_fixture.h"
#include "effects.h"
#include "film.h"
#include "rays.h"
#include "render.h"
#include "traversal.h"
#include <math.h>
#include <stdio.h>
#include <stdlib.h>

enum { WIDTH = 521, HEIGHT = 67 };

/** Smoke on the left, a spark crossing the second tile and a fully hidden
 * emitter at the center. Moving both front particles behind the wall clears it. */
static bool scene(int64_t id, int phase) {
    const double z = phase == 2 ? -1 : 1;
    if (!tenon_rt_clear(id) ||
        tenon_rt_material(id, .6, .3, .2, 0, .5, 0, 1.5, .1, .1, .1, 0, 1, 0, 0, 0, 0) != 0 ||
        tenon_rt_triangle(id, 0, 1, -4, -4, 0, 4, -4, 0, 0, 4, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1,
                          -4, -4, 0, 4, -4, 0, 0, 4, 0) != 1 ||
        !tenon_effects_begin(id))
        return false;
    if (phase == 0)
        return true;
    return tenon_effects_put(id, -.6, 0, z, .12, 0, 1, 0, 1, 0, 0, 0, 2) &&
           tenon_effects_put(id, 0, 0, -1, .15, 0, 1, 0, 1, 2, 4, 5, -2) &&
           tenon_effects_put(id, .96, 0, z, .08, 1, 0, 0, .5, 11, 1, .4, -3) &&
           tenon_effects_bound(id, 0, 0, 0, 0, 9);
}

static bool validate(const Frame* f, int phase) {
    for (int y = 0; y < HEIGHT; ++y)
        for (int x = 0; x < WIDTH; ++x) {
            float v = f->resolved[y * WIDTH + x].x;
            bool visible = phase == 1 && y == HEIGHT / 2 &&
                           ((x >= 98 && x <= 110) || x >= 503);
            bool clear = phase == 2 || (x >= 154 && x <= 453) || y < 20 || y > 46;
            if ((v != 0 && v != 1) || (visible && v != 1) || (clear && v != 0)) {
                fprintf(stderr, "particle hint (%d, %d) phase %d = %g\n", x, y, phase, v);
                return false;
            }
        }
    return true;
}

static bool submit(int64_t id, int phase, bool variance, int filter) {
    Frame* f = rt_frame(id);
    Gpu* g = f->gpu;
    Reconstruction* r = g->guides;
    if (!scene(id, phase) ||
        !tenon_rt_camera(id, 1, 0, 0, 2, 1, 0, 0, 0, 1, 0, 0, 0, -1, 0, 2, .01, 100) ||
        !tenon_rt_begin(id, WIDTH, HEIGHT, variance ? 2 : 1, 1, 0, 3, filter != 0, 0) ||
        !tenon_rays_jitter(id, .125, -.125, -1) || (variance && !tenon_film_analyze(id)))
        return false;
    if (f->compute && f->dirty &&
        (tenon_traversal_begin(id) != 1 || !tenon_traversal_node(id, 0, 1, 1, -4, -4, -1, 4, 4, 1)))
        return false;
    if (!tenon_rt_dispatch(id, filter) || !r->ready ||
        !!(f->scene.options & FILM_PARTICLE_BIAS) != !!phase)
        return false;
    if (!phase)
        return tenon_rays_finish(id, 1);
    if (!r->bias.image || r->bias.format != VK_FORMAT_R32_SFLOAT || r->bias.staging.buffer ||
        !tenon_rays_target(id, WIDTH, HEIGHT))
        return false;
    Test t = {0};
    Surface images[] = {r->bias, r->images[OUTPUT_HDR]};
    bool ok = prepare(g->d.device, &t, images, 2, 1) && reconstruction_begin(g, r, f);
    if (ok) {
        dispatch(g, &t, WIDTH, HEIGHT);
        ok = reconstruction_end(g, r, f) && validate(f, phase);
    }
    release(g->d.device, &t);
    return ok && tenon_rays_finish(id, 1);
}

int main(int argc, char** argv) {
    int64_t id = tenon_rt_create(argc > 1 ? atoi(argv[1]) : 3, -1);
    if (id <= 0)
        return id ? 1 : 77;
    Gpu* g = rt_frame(id)->gpu;
    bool ok = true;
    for (int rr = 0; ok && rr <= 1; rr++) {
        g->d.dlss = NGX_SR | (rr ? NGX_RR : 0);
        Reconstruction r = {0};
        ok = reconstruction_size(g, &r, WIDTH + 8, HEIGHT + 8, WIDTH, HEIGHT) &&
             reconstruction_area(&r, WIDTH, HEIGHT) && submit(id, 0, false, 0) && !r.bias.image &&
             submit(id, 1, false, 0) && submit(id, 1, true, rr ? 0 : 1) &&
             submit(id, 2, true, 0) && submit(id, 0, false, 0);
        reconstruction_free(g, &r);
    }
    g->d.dlss = 0;
    tenon_rt_destroy(id);
    return ok ? 0 : 1;
}
