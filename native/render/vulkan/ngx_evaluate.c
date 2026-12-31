#include "ngx.h"
#include "projection.h"
#include "../../dlss.h"
#ifndef TENON_NGX_MODULE
#include "../ngx/inputs.h"
#endif
#include <stdlib.h>

/** Legacy direct providers can change their film dimensions between frames. */
static bool prepare(Gpu* g, Frame* f) {
    Ngx* n = g->ngx;
    VkExtent3D in = n->bridge.active;
    VkExtent3D out = n->bridge.images[OUTPUT_HDR].extent;
    if (n->feature && in.width == f->scene.width && in.height == f->scene.height &&
        out.width == f->resolved_width && out.height == f->resolved_height)
        return true;
    if (n->resolution.target || g->d.dlss != NGX_SR)
        return false;
    ngx_release(g);
    return ngx_configure(g, 0, 0, 0, f->resolved_width, f->resolved_height, f->scene.width,
                         f->scene.height);
}

int32_t tenon_dlss_evaluate(int64_t id, double seconds, int32_t reset) {
    Frame* f = rt_frame(id);
    if (!f || !f->gpu || !f->gpu->ngx || f->completed || f->resolved_written ||
        f->resolved_width < 32 || f->resolved_height < 32 || !(seconds >= 0 && seconds <= 60) ||
        !prepare(f->gpu, f))
        return 0;
    Gpu* g = f->gpu;
    Ngx* n = g->ngx;
    if (!reconstruction_begin(g, &n->bridge, f))
        return 0;
    gpu_time_mark(g, TIME_INPUT);
    n->reset = n->first || reset;
    bool rr = g->d.dlss & NGX_RR;
#ifdef TENON_NGX_MODULE
    if (!ngx_module_evaluate(g, f, seconds))
        return 0;
#else
    NVSDK_NGX_Resource_VK resources[GUIDE_COUNT];
    for (unsigned i = 0; i < n->bridge.count; ++i)
        resources[i] = ngx_resource(n->bridge.images + i, i == OUTPUT_HDR);
    NVSDK_NGX_Resource_VK mask;
    NVSDK_NGX_Resource_VK* bias = NULL;
    if (n->bridge.ready && !f->guides_changed && (f->scene.options & FILM_PARTICLE_BIAS)) {
        mask = ngx_resource(&n->bridge.bias, false);
        bias = &mask;
    }
    Projection camera;
    if (rr && !projection(f->scene.current, &camera))
        return 0;
    const NvEvaluation args = {.cmd = g->cmd,
                               .feature = n->feature,
                               .parameters = n->parameters,
                               .resources = resources,
                               .bias = bias,
                               .width = f->scene.width,
                               .height = f->scene.height,
                               .reset = n->reset,
                               .x = f->scene.jitter.x,
                               .y = f->scene.jitter.y,
                               .ms = (float)(seconds * 1000),
                               .view = camera.view.m,
                               .clip = camera.clip.m};
    if (!ngx_ok(rr ? nv_reconstruct(&args) : nv_upscale(&args),
                rr ? "EvaluateRayReconstruction" : "EvaluateSuperSampling"))
        return 0;
#endif
    gpu_time_mark(g, rr ? TIME_RR : TIME_SR);
    if (!reconstruction_end(g, &n->bridge, f))
        return 0;
    ++n->serial;
    n->first = false;
    if (getenv("TENON_NGX_TRACE"))
        fprintf(stderr, "Tenon NGX: evaluated %ux%u -> %ux%u reset=%d\n", f->scene.width,
                f->scene.height, f->resolved_width, f->resolved_height, n->reset);
    return 1;
}
