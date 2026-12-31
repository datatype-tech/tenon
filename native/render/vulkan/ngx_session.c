#include "ngx.h"
#include "projection.h"
#include <stdlib.h>
#include <string.h>

/** Translate the full client's profile to the same module interface as exported games. */
static LiveSettings settings(const Gpu* g, unsigned preset, unsigned ow, unsigned oh) {
    const char* alpha = getenv("TENON_DLSS_UI_ALPHA");
    return (LiveSettings){.preset = preset,
                          .model = g->ngx->model,
                          .output_width = ow,
                          .output_height = oh,
                          .dynamic = g->ngx->resolution.target != 0,
                          .alpha = (g->d.dlss & NGX_FG) && (!alpha || strcmp(alpha, "0"))};
}

bool ngx_module_range(Gpu* g, unsigned preset, unsigned ow, unsigned oh, DlssRange* range) {
    const LiveSettings cfg = settings(g, preset, ow, oh);
    return ngx_ok(g->ngx->api->range(&cfg, range), "optimal settings");
}

bool ngx_module_create(Gpu* g, unsigned preset, unsigned w, unsigned h, unsigned ow, unsigned oh) {
    LiveSettings cfg = settings(g, preset, ow, oh);
    cfg.width = w;
    cfg.height = h;
    g->ngx->feature = ngx_ok(g->ngx->api->create(&cfg, g->cmd), "create features");
    return g->ngx->feature;
}

/** Images keep their allocated extent while the active input rectangle changes per frame. */
bool ngx_module_evaluate(Gpu* g, const Frame* f, double seconds) {
    Ngx* n = g->ngx;
    LiveFrame* data = &n->frame;
    *data = (LiveFrame){.cmd = g->cmd,
                        .width = f->scene.width,
                        .height = f->scene.height,
                        .reset = n->reset,
                        .jitter_x = f->scene.jitter.x,
                        .jitter_y = f->scene.jitter.y,
                        .milliseconds = (float)(seconds * 1000),
                        .near_depth = f->scene.current.lens.z,
                        .far_depth = f->scene.current.lens.w};
    for (unsigned i = 0; i < n->bridge.count; ++i)
        data->images[i] = ngx_image(n->bridge.images + i);
    if (n->bridge.ready && !f->guides_changed && (f->scene.options & FILM_PARTICLE_BIAS))
        data->bias = ngx_image(&n->bridge.bias);
    Projection camera;
    if (projection(f->scene.current, &camera)) {
        memcpy(data->view, camera.view.m, sizeof(data->view));
        memcpy(data->clip, camera.clip.m, sizeof(data->clip));
    } else if (g->d.dlss & (NGX_RR | NGX_FG)) {
        return false;
    }
    return ngx_ok(n->api->evaluate(data), "evaluate reconstruction");
}
