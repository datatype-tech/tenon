#include "compute_fixture.h"
#include "film.h"
#include "rays.h"
#include "render.h"
#include "traversal.h"
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

enum { WIDTH = 513, HEIGHT = 515 };

/** A sloped surface exposes source-row and filter-apron errors in either edge tile. */
static bool scene(int64_t id) {
    return tenon_rt_clear(id) &&
           tenon_rt_material(id, .6, .3, .2, 0, .5, 0, 1.5, .1, .1, .1, 0, 1, 0, 0, 0, 0) == 0 &&
           tenon_rt_triangle(id, 0, 1, -8, -8, -1.5, 8, -8, .5, 0, 8, .5, 0, 0, 1, 0, 0, 1, 0, 0, 1,
                             -8, -8, -1.5, 8, -8, .5, 0, 8, .5) == 1;
}

static bool check(const Frame* f) {
    for (size_t i = 0; i < f->pixel_count; ++i) {
        const Vec4 v = f->resolved[i];
        const Pixel p = f->pixels[i];
        float z = p.color_depth.w;
        float projected = ((z - .5f) / 9.5f) * (10.f / z);
        if (!(z > .5f && z < 10 && fabsf(v.z - projected) < 2e-6f && v.x == p.motion_id.x &&
              v.y == p.motion_id.y && v.w == p.color_depth.x)) {
            fprintf(stderr, "SR sample %zu: depth %.8g/%.8g, motion %.6g %.6g/%.6g %.6g\n", i, v.z,
                    projected, v.x, v.y, p.motion_id.x, p.motion_id.y);
            return false;
        }
    }
    return true;
}

/** No NGX evaluation. Validate subrect layout, variance, spatial filtering and pixel overrides. */
static bool submit(int64_t id, Test* t, int step) {
    Frame* f = rt_frame(id);
    Gpu* g = f->gpu;
    Reconstruction* r = g->guides;
    const int modes[] = {0, 1, 2, 0, 2, 0, 1, 0, 2, 2};
    const int filter = modes[step];
    const bool variance = filter == 2 || step == 3;
    const bool override = step == 6;
    const bool upload = step == 4 || step == 5 || override || step == 8 || step == 9;
    /** Updating only a texture must not replay the object's previous movement. */
    if (step == 2)
        f->texels_dirty = true;
    if (!tenon_rt_camera(id, 0, step * .07, 0, 2, .45, 0, 0, 0, .45, 0, 0, 0, -1, 0, 2, .5, 10) ||
        !tenon_rt_begin(id, WIDTH, HEIGHT, variance ? 2 : 1, 1, 0, 3, filter != 0, 0) ||
        !tenon_rays_jitter(id, .125, -.125, -1) || (variance && !tenon_film_analyze(id)))
        return false;
    if (step == 2 && f->scene.history != 1)
        return false;
    if (f->compute && f->dirty &&
        (!tenon_traversal_begin(id) || !tenon_traversal_node(id, 0, 1, 1, -8, -8, -2, 8, 8, 1)))
        return false;
    if (!tenon_rt_dispatch(id, filter) || !(f->scene.options & FILM_GUIDES) ||
        (f->scene.options & FILM_RR) || !r->ready || f->guides_changed ||
        !!g->filtered.mapped != (filter || variance) || !tenon_rays_target(id, WIDTH, HEIGHT))
        return false;
    if (f->hdr_changed != (filter == 2) || f->filter_matches != (filter == 2) || r->hdr_overridden)
        return false;
    /** Edit only the pending filter, or only the raw HDR. Neither changes reprojection. */
    if ((step == 4 || step == 5 || step == 9) &&
        !tenon_rays_rgb(id, WIDTH * HEIGHT - 1, step == 4, 15.75, 1.5, 3.25))
        return false;
    if (filter == 2 && step != 8 && step != 9 && !tenon_rays_resolve(id))
        return false;
    if (override && !tenon_rays_pixel(id, WIDTH * HEIGHT - 1, 2, .3, 1, 7, 0, 0, 1, .25, .1, .2, .3,
                                      0, 5, -2, 1, 0))
        return false;
    if (f->guides_changed != override || !reconstruction_begin(g, r, f))
        return false;
    dispatch(g, t, WIDTH, HEIGHT);
    if (!reconstruction_end(g, r, f) || r->hdr_overridden != upload ||
        !!r->images[INPUT_HDR].staging.buffer != (step >= 4) ||
        !!r->images[INPUT_DEPTH].staging.buffer != (step >= 6) ||
        !!r->images[INPUT_MOTION].staging.buffer != (step >= 6) || !check(f))
        return false;
    if (step == 9) {
        /** An earlier evaluation replaced the device HDR. Restoring the pristine filter
         * must repopulate the image even though the CPU no longer marks it as edited. */
        if (!tenon_rays_resolve(id) || f->hdr_changed || !reconstruction_begin(g, r, f))
            return false;
        dispatch(g, t, WIDTH, HEIGHT);
        if (!reconstruction_end(g, r, f) || !check(f))
            return false;
    }
    return tenon_rays_finish(id, 1);
}

/** Compare identical input through both paths including the tail tiles, where only one
 * row or column of a spatial apron belongs to the final image. Alternate back to AOVs. */
static bool resident(int64_t id, Test* t, int filter, Vec4* expected, bool device) {
    Frame* f = rt_frame(id);
    Gpu* g = f->gpu;
    Reconstruction* r = g->guides;
    gpu_time_event(g, 1, filter * 2 + device, stdout);
    if (!tenon_rt_reset_history(id))
        return false;
    int mode = device ? tenon_rt_begin_device(id, WIDTH, HEIGHT, 1, 1, 0, 4)
                      : tenon_rt_begin(id, WIDTH, HEIGHT, 1, 1, 0, 4, filter, 0);
    if (mode < 2 || !!f->pixels == device || !tenon_rays_jitter(id, .25, -.125, -1) ||
        (device && (tenon_rt_dispatch(id, 2) || tenon_film_analyze(id) ||
                    tenon_rays_rgb(id, 0, 0, 1, 1, 1) || tenon_rays_resolve(id))))
        return false;
    if (!tenon_rt_dispatch(id, filter) || !r->ready || !tenon_rays_target(id, WIDTH, HEIGHT) ||
        !!g->pixels.mapped == device || !!g->filtered.mapped != (filter && !device) ||
        !reconstruction_begin(g, r, f) || r->hdr_overridden)
        return false;
    dispatch(g, t, WIDTH, HEIGHT);
    if (!reconstruction_end(g, r, f) || !tenon_rays_finish(id, 1))
        return false;
    if (g->profile.invocations.pool) {
        const Invocations* q = &g->profile.invocations;
        if (q->lost || q->pending || q->observed[0] != g->d.compute ||
            q->observed[1] != (filter != 0))
            return false;
    }
    if (g->profile.pool) {
        const GpuProfile* p = &g->profile;
        size_t bytes = device ? 0 : (64 + 16 * filter) * f->pixel_count;
        if (p->lost || p->count[TIME_TRACE] != 4 || p->count[TIME_FILTER] != 4u * filter ||
            p->count[TIME_GUIDES] != 4 || p->batches != (device ? 1 : 4) ||
            p->film_bytes != bytes || p->upload_bytes)
            return false;
        gpu_time_event(g, 3, 0, stdout);
    }
    if (!device) {
        memcpy(expected, f->resolved, f->resolved_count * sizeof(Vec4));
        return check(f) && isfinite(tenon_rt_sample(id, 0, 0, 1, 0));
    }
    return !f->pixel_capacity && !f->cpu_filter && !f->variance &&
           isnan(tenon_rays_read(id, 0, 0, 0)) && isnan(tenon_rt_sample(id, 0, 0, 1, 0)) &&
           isfinite(tenon_rt_sample(id, 0, 0, 0, 0)) &&
           !memcmp(expected, f->resolved, f->resolved_count * sizeof(Vec4));
}

static bool compare(int64_t id, Test* t) {
    Frame* f = rt_frame(id);
    if (tenon_rt_begin_device(id, WIDTH, HEIGHT, 1, 1, 0, 4))
        return false;
    f->dlss_height = HEIGHT;
    Vec4* expected = malloc(WIDTH * HEIGHT * sizeof(Vec4));
    if (!expected)
        return false;
    bool ok = resident(id, t, 0, expected, false) && resident(id, t, 0, expected, true) &&
              resident(id, t, 1, expected, false) && resident(id, t, 1, expected, true) &&
              resident(id, t, 0, expected, false);
    free(expected);
    return ok;
}

int main(int argc, char** argv) {
    int64_t id = tenon_rt_create(argc > 1 ? atoi(argv[1]) : 3, -1);
    if (id <= 0)
        return id == 0 ? 77 : 1;
    Gpu* g = rt_frame(id)->gpu;
    Reconstruction r = {0};
    Test t = {0};
    g->d.dlss = NGX_SR;
    bool ok = scene(id) && reconstruction_size(g, &r, WIDTH + 3, HEIGHT + 7, WIDTH, HEIGHT) &&
              reconstruction_area(&r, WIDTH, HEIGHT) && g->guides == &r && r.count == IMAGE_COUNT &&
              prepare(g->d.device, &t, r.images, r.count, OUTPUT_HDR);
    for (int i = 0; i < 10 && ok; ++i) {
        ok = submit(id, &t, i);
        if (!ok)
            fprintf(stderr, "SR reprojection case %d failed\n", i);
    }
    if (ok && !compare(id, &t)) {
        fprintf(stderr, "device-only film mismatch\n");
        ok = false;
    }
    release(g->d.device, &t);
    reconstruction_free(g, &r);
    g->d.dlss = 0;
    ok = ok && !g->guides && !g->d.surface_bytes;
    tenon_rt_destroy(id);
    return ok ? 0 : 1;
}
