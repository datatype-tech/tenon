#include "../dlss.h"
#include "../render.h"
#include "scene.h"
#include "dlss_plan.h"
#ifdef TENON_NGX
#include "vulkan/ngx.h"
#include <stdlib.h>
#endif

int32_t tenon_rt_interpolation(int64_t id, int32_t enabled) {
    Frame* f = rt_frame(id);
    if (!f || (enabled != 0 && enabled != 1))
        return 0;
    f->interpolation_paused = !enabled;
    return 1;
}

int32_t tenon_dlss_provider(void) {
#ifdef TENON_NGX_MODULE
    return ngx_module_available() ? 2 : 3;
#elif defined(TENON_NGX)
    return 1;
#else
    return 0;
#endif
}

int32_t tenon_dlss_compiled(void) {
    int32_t provider = tenon_dlss_provider();
    return provider == 1 || provider == 2;
}

static int64_t configure(int32_t backend, int32_t index, int32_t mode, int32_t rr,
                         int32_t multiplier, int32_t width, int32_t height, int32_t input_width,
                         int32_t input_height, int32_t target, int32_t model, int32_t goal) {
    if (!tenon_dlss_compiled() || (backend != 2 && backend != 4) || index < -1 ||
        (unsigned)mode > 5 || (unsigned)rr > 1 || (unsigned)multiplier > 6 || multiplier == 1 ||
        target < -1 || target > 1000 || (target > 0 && target < 30) || width < 32 || width > 8192 ||
        height < 32 || height > 8192 || width * height > 33177600)
        return 0;
    if (goal && (goal < 30 || goal > 1000 || mode <= 0 || mode >= 5))
        return 0;
    if (!dlss_hint(rr, model))
        return 0;
    if (mode ? input_width != 0 || input_height != 0
             : input_width < 1 || input_height < 1 || input_width > width || input_height > height)
        return 0;
#ifdef TENON_NGX
    unsigned features = (rr ? NGX_RR : NGX_SR) | (multiplier || target >= 0 ? NGX_FG : 0);
    int64_t id = rt_frame_create(backend, index, features);
    if (id > 0) {
        Gpu* g = rt_frame(id)->gpu;
        g->ngx->model = model;
        g->ngx->resolution.target = goal;
        rt_frame(id)->dlss_height = height;
        rt_frame(id)->adaptive_input = goal > 0;
        if (ngx_configure(g, mode, multiplier, target < 0 ? 0 : target, width, height, input_width,
                          input_height))
            return id;
        tenon_rt_destroy(id);
    }
#endif
    return 0;
}

int64_t tenon_dlss_open(int32_t backend, int32_t index, int32_t mode, int32_t rr,
                        int32_t multiplier, int32_t width, int32_t height, int32_t input_width,
                        int32_t input_height) {
    return configure(backend, index, mode, rr, multiplier, width, height, input_width, input_height,
                     -1, 0, 0);
}

int64_t tenon_dlss_adaptive(int32_t backend, int32_t index, int32_t mode, int32_t rr,
                            int32_t target, int32_t width, int32_t height, int32_t input_width,
                            int32_t input_height) {
    if (target < 0)
        return 0;
    return configure(backend, index, mode, rr, 0, width, height, input_width, input_height, target,
                     0, 0);
}

int64_t tenon_dlss_profile(int32_t backend, int32_t index, int32_t mode, int32_t rr,
                           int32_t multiplier, int32_t target, int32_t model, int32_t width,
                           int32_t height, int32_t input_width, int32_t input_height) {
    if (target < 0 || (multiplier != -1 && target != 0))
        return 0;
    return configure(backend, index, mode, rr, multiplier == -1 ? 0 : multiplier, width, height,
                     input_width, input_height, multiplier == -1 ? target : -1, model, 0);
}

int64_t tenon_dlss_dynamic(int32_t backend, int32_t index, int32_t mode, int32_t rr,
                           int32_t multiplier, int32_t target, int32_t model, int32_t width,
                           int32_t height, int32_t goal) {
    if (goal <= 0 || target < 0 || (multiplier != -1 && target != 0))
        return 0;
    return configure(backend, index, mode, rr, multiplier == -1 ? 0 : multiplier, width, height, 0,
                     0, multiplier == -1 ? target : -1, model, goal);
}

int32_t tenon_dlss_feedback(int64_t id, double seconds) {
#ifdef TENON_NGX
    Frame* frame = rt_frame(id);
    if (!frame || !frame->adaptive_input || !frame->completed || !frame->gpu || !frame->gpu->ngx)
        return 0;
    Ngx* n = frame->gpu->ngx;
    DlssResolution* r = &n->resolution;
    if (n->feedback == n->serial)
        return 0;
    n->feedback = n->serial;
    if (dlss_feedback(r, seconds)) {
        if (getenv("TENON_NGX_TRACE"))
            fprintf(stderr, "Tenon NGX: next input %ux%u target=%u\n", r->width, r->height,
                    r->target);
        return reconstruction_area(&n->bridge, r->width, r->height);
    }
    return 1;
#else
    (void)id;
    (void)seconds;
    return 0;
#endif
}

int32_t tenon_dlss_dimension(int64_t id, int32_t axis) {
#ifdef TENON_NGX
    Frame* frame = rt_frame(id);
    if (frame && frame->gpu && frame->gpu->ngx && (unsigned)axis < 4) {
        Ngx* n = frame->gpu->ngx;
        if (axis >= 2)
            return axis == 2 ? n->resolution.min_w : n->resolution.min_h;
        VkExtent3D in = n->bridge.active;
        return axis ? in.height : in.width;
    }
#else
    (void)id;
    (void)axis;
#endif
    return 0;
}

#ifndef TENON_NGX
int32_t tenon_dlss_evaluate(int64_t id, double seconds, int32_t reset) {
    (void)id;
    (void)seconds;
    (void)reset;
    return 0;
}
#endif
