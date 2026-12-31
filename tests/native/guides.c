#include "film.h"
#include "rays.h"
#include "render.h"
#include "compute_fixture.h"
#include "traversal.h"
#include <math.h>
#include <stdio.h>
#include <stdlib.h>

enum { WIDTH = 521, HEIGHT = 17 };

static bool check(float value, float expected, const char* channel, size_t i) {
    if (fabsf(value - expected) < 0.0003f)
        return true;
    fprintf(stderr, "%s[%zu] = %g, expected %g\n", channel, i, value, expected);
    return false;
}

static bool sample_images(int64_t id, bool variance) {
    Frame* f = rt_frame(id);
    Gpu* g = f->gpu;
    Reconstruction* r = g->guides;
    Test t = {0};
    if (!r || !r->ready || f->guides_changed || r->images[INPUT_DIFFUSE].staging.buffer ||
        r->images[INPUT_HDR].staging.buffer || f->hdr_changed ||
        r->images[INPUT_NORMAL].staging.buffer || r->images[INPUT_DISTANCE].staging.buffer ||
        r->images[INPUT_DEPTH].staging.buffer || r->images[INPUT_MOTION].staging.buffer ||
        r->images[INPUT_SPECULAR].staging.buffer || !!g->filtered.mapped != variance ||
        !tenon_rays_target(id, WIDTH, HEIGHT))
        return false;
    bool ok = prepare(g->d.device, &t, r->images, r->count, OUTPUT_HDR) &&
              reconstruction_begin(g, r, f);
    if (ok && r->images[INPUT_HDR].staging.buffer)
        ok = false;
    if (ok) {
        dispatch(g, &t, WIDTH, HEIGHT);
        ok = reconstruction_end(g, r, f);
    }
    release(g->d.device, &t);
    return ok;
}

/** Trace a matte surface across two differently sized tiles. No NGX runtime is evaluated. */
static bool submit(int64_t id, unsigned taps, bool guides, bool variance, float offset) {
    Frame* f = rt_frame(id);
    Gpu* g = f->gpu;
    g->d.dlss = guides ? NGX_SR | NGX_RR : 0;
    if (!tenon_rt_camera(id, 1, offset, 0, 2, 1, 0, 0, 0, 1, 0, 0, 0, -1, 0, 2, .01, 100) ||
        !tenon_rt_texture_filter(id, taps) ||
        !tenon_rt_begin(id, WIDTH, HEIGHT, variance ? 2 : 1, 1, 0, 1, 0, 0) ||
        !tenon_rays_jitter(id, .25, -.25, -1) || (variance && !tenon_film_analyze(id)))
        return false;
    if (f->compute && f->dirty &&
        (tenon_traversal_begin(id) != 1 || !tenon_traversal_node(id, 0, 1, 1, -4, -4, -1, 4, 4, 1)))
        return false;
    if (!tenon_rt_dispatch(id, 0) || !!(f->scene.options & FILM_GUIDES) != guides ||
        film_anisotropy(f->scene.options) != taps)
        return false;
    if (guides && !sample_images(id, variance))
        return false;
    for (size_t i = 0; i < f->pixel_count; ++i) {
        Pixel p = f->pixels[i];
        if (!check(p.normal_roughness.z, 1, "normal", i) ||
            !check(p.normal_roughness.w, .5, "roughness", i) ||
            !check(p.color_depth.w, 2, "depth", i) ||
            !check(p.motion_id.x, offset * WIDTH / 2, "motion", i) ||
            !check(p.motion_id.y, 0, "motion-y", i) ||
            (variance && !check(f->variance[i], 0, "variance", i)))
            return false;
        if (!guides)
            continue;
        Vec4 v = f->resolved[i];
        if (i / WIDTH % 2) {
            if (!check(v.x, p.normal_roughness.z, "device normal", i) ||
                !check(v.y, p.normal_roughness.w, "device roughness", i) ||
                !check(v.z, p.albedo_distance.w, "device distance", i) ||
                !check(v.w, (2 - .01f) / (100 - .01f), "device depth", i))
                return false;
        } else if (i % WIDTH % 2) {
            if (!check(v.x, p.motion_id.x, "device motion x", i) ||
                !check(v.y, p.motion_id.y, "device motion y", i) ||
                !check(v.z, p.color_depth.x, "device HDR", i) || !check(v.w, 1, "alpha", i))
                return false;
        } else if (!check(v.x, .6, "diffuse.r", i) || !check(v.y, .3, "diffuse.g", i) ||
                   !check(v.z, .2, "diffuse.b", i) || !check(v.w, .04, "specular.r", i))
            return false;
    }
    return tenon_rays_finish(id, 1);
}

/** Shrink an active rectangle without reallocating its plane images. Probe both the
 * horizontal tail tile and the final row of the subrectangle through shader reads. */
static bool resize_input(int64_t id, Reconstruction* r) {
    Frame* f = rt_frame(id);
    Gpu* g = f->gpu;
    reconstruction_free(g, r);
    g->d.dlss = NGX_SR | NGX_RR;
    f->adaptive_input = true;
    f->dlss_height = HEIGHT;
    /** Hold the sampler constant across the two extents to preserve motion history. */
    if (!tenon_rt_texture_filter(id, 4) ||
        !reconstruction_size(g, r, 2 * WIDTH, 2 * HEIGHT, WIDTH, HEIGHT) ||
        !tenon_rt_begin(id, 2 * WIDTH, 2 * HEIGHT, 1, 1, 0, 1, 0, 0) ||
        !tenon_rays_jitter(id, .1, -.1, -1) || !tenon_rt_dispatch(id, 0) ||
        !r->ready || !tenon_rays_finish(id, 1))
        return false;
    Pixel* saved = f->pixels;
    VkImage guide = r->images[INPUT_DEPTH].image;
    if (reconstruction_area(r, 0, 1) || reconstruction_area(r, WIDTH, 2 * HEIGHT + 1) ||
        reconstruction_area(r, 2 * WIDTH + 1, HEIGHT) || !reconstruction_area(r, WIDTH, HEIGHT) ||
        r->ready || !submit(id, 4, true, false, .125f))
        return false;
    return f->pixels == saved && f->pixel_count == WIDTH * HEIGHT &&
           f->pixel_capacity == 4 * WIDTH * HEIGHT && f->scene.jitter.w == 2 * HEIGHT &&
           r->images[INPUT_DEPTH].image == guide && r->images[INPUT_DEPTH].extent.width == 2 * WIDTH;
}

/** With the triangle behind us, even the last tile must carry sky rotation into RR and FG.
 * Changing eye position alone, jitter and a cut must all produce zero sky displacement. */
static bool sky(int64_t id, float angle, float offset, bool rotation, bool cut) {
    Frame* f = rt_frame(id);
    float c = cosf(angle), s = sinf(angle);
    if ((cut && !tenon_rt_reset_history(id)) ||
        !tenon_rt_camera(id, 0, offset, 0, -4, c, 0, s, 0, 1, 0, s, 0, -c, 0, 2, .01, 100) ||
        !tenon_rt_begin(id, WIDTH, HEIGHT, 1, 1, 0, 1, 0, 0) ||
        !tenon_rays_jitter(id, .25, -.25, -1) || !tenon_rt_dispatch(id, 0) ||
        !sample_images(id, false))
        return false;
    for (size_t i = 0; i < f->pixel_count; ++i) {
        Pixel p = f->pixels[i];
        float u = 2 * ((i % WIDTH + .75f) / WIDTH) - 1;
        float v = 2 * ((i / WIDTH + .25f) / HEIGHT) - 1;
        float z = c - s * u;
        float dx = rotation ? ((s + u * c) / z - u) * WIDTH * .5f : 0;
        float dy = rotation ? (v / z - v) * HEIGHT * .5f : 0;
        if (!check(p.color_depth.w, 0, "sky depth", i) || !check(p.motion_id.x, dx, "sky x", i) ||
            !check(p.motion_id.y, dy, "sky y", i) || !check(p.motion_id.z, 0, "sky id", i))
            return false;
        if (i / WIDTH % 2) {
            if (!check(f->resolved[i].w, 1, "sky device depth", i))
                return false;
        } else if (i % WIDTH % 2 && (!check(f->resolved[i].x, dx, "sky device x", i) ||
                                     !check(f->resolved[i].y, dy, "sky device y", i)))
            return false;
    }
    return tenon_rays_finish(id, 1);
}

static bool exercise(int64_t id, Reconstruction* bridge) {
    Gpu* g = rt_frame(id)->gpu;
    if (!tenon_rt_clear(id) ||
        tenon_rt_material(id, .6, .3, .2, 0, .5, 0, 1.5, .1, .1, .1, 0, 1, 0, 0, 0, 0) != 0 ||
        tenon_rt_triangle(id, 0, 1, -4, -4, 0, 4, -4, 0, 0, 4, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1,
                          -4, -4, 0, 4, -4, 0, 0, 4, 0) != 1 ||
        !submit(id, 1, false, false, 0))
        return false;
    g->d.dlss = NGX_SR | NGX_RR;
    if (!reconstruction_size(g, bridge, WIDTH, HEIGHT, WIDTH, HEIGHT))
        return false;
    return submit(id, 1, true, false, .125f) && submit(id, 16, true, true, 0) &&
           submit(id, 2, true, false, 0) && submit(id, 16, false, true, 0) && resize_input(id, bridge) &&
           sky(id, 0, 0, false, false) && sky(id, 0, 1, false, false) &&
           sky(id, .11f, 14, true, false) && sky(id, 0, 2, false, true);
}

int main(int argc, char** argv) {
    int64_t id = tenon_rt_create(argc > 1 ? atoi(argv[1]) : 3, -1);
    if (id <= 0)
        return id == 0 ? 77 : 1;
    Gpu* g = rt_frame(id)->gpu;
    Reconstruction bridge = {0};
    bool ok = exercise(id, &bridge);
    g->d.dlss = 0;
    reconstruction_free(g, &bridge);
    tenon_rt_destroy(id);
    return ok ? 0 : 1;
}
