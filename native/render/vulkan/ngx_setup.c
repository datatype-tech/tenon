#include "ngx.h"
#include <string.h>
#include "../dlss_plan.h"
#ifndef TENON_NGX_MODULE
#include "../ngx/settings.h"
#include "../ngx/memory.h"
#endif

/** Release partially constructed sessions as well as fully active ones. */
void ngx_release(Gpu* g) {
    Ngx* n = g->ngx;
    generation_destroy(g);
#ifdef TENON_NGX_MODULE
    if (n->initialized)
        n->api->release();
    n->feature = false;
#else
    if (n->feature)
        NVSDK_NGX_VULKAN_ReleaseFeature(n->feature);
    if (n->parameters)
        NVSDK_NGX_VULKAN_DestroyParameters(n->parameters);
    n->feature = NULL;
    n->parameters = NULL;
#endif
    reconstruction_free(g, &n->bridge);
}

/** Finish all fallible device setup before the application commits to the requested path. */
bool ngx_configure(Gpu* g, unsigned mode, unsigned multiplier, unsigned target, unsigned ow,
                   unsigned oh, unsigned w, unsigned h) {
    Ngx* n = g->ngx;
    bool rr = g->d.dlss & NGX_RR;
    unsigned index = mode ? mode : dlss_mode(w, ow);
    if (!index || index > 5)
        return false;
    DlssRange range = {0};
#ifdef TENON_NGX_MODULE
    if (!ngx_module_range(g, index, ow, oh, &range))
        return false;
#else
    NVSDK_NGX_PerfQuality_Value q = nv_quality(index);
    if (!ngx_ok(nv_optimum(n->capabilities, rr, q, ow, oh, &range), "GetOptimalSettings"))
        return false;
#endif
    if (!dlss_size(range, ow, oh, &w, &h) || (index == 5 && (w != ow || h != oh))) {
        fprintf(stderr, "Tenon NGX: unsupported input %ux%u, recommended %ux%u\n", w, h, range.w,
                range.h);
        return false;
    }
    unsigned goal = n->resolution.target;
    if (goal) {
        if (!dlss_interval(&n->resolution, range, ow, oh, goal)) {
            fprintf(stderr, "Tenon NGX: runtime has no dynamic input range for this preset\n");
            return false;
        }
        fprintf(stderr, "Tenon NGX: input range %ux%u..%ux%u target=%u\n", n->resolution.min_w,
                n->resolution.min_h, w, h, goal);
    }
#ifndef TENON_NGX_MODULE
    if (!ngx_ok(NVSDK_NGX_VULKAN_AllocateParameters(&n->parameters), "AllocateParameters"))
        return false;
    nv_model(n->parameters, rr, index, n->model);
#endif
    if (n->model)
        fprintf(stderr, "Tenon NGX: %s model hint requested=%c\n", rr ? "RR" : "SR", (int)n->model);
    bool ready = reconstruction_size(g, &n->bridge, w, h, ow, oh) && commands_begin(g);
#ifdef TENON_NGX_MODULE
    ready = ready && ngx_module_create(g, index, w, h, ow, oh);
#else
    ready = ready && ngx_ok(nv_create(g->d.device, g->cmd, &n->feature, n->parameters, rr, true, w,
                                      h, ow, oh, q),
                            "CreateFeature");
#endif
    if (!ready || !n->feature || !commands_submit(g) ||
        ((g->d.dlss & NGX_FG) && !generation_create(g, multiplier, target, ow, oh))) {
        ngx_release(g);
        return false;
    }
#ifndef TENON_NGX_MODULE
    const bool fg = (g->d.dlss & NGX_FG) != 0;
    tenon_ngx_memory(n->capabilities, rr, fg, fg && generation_needs_alpha(g), w, h, ow, oh);
#endif
    n->first = true;
    static const char* modes[] = {"quality", "balanced", "performance", "ultra-performance",
                                  "dlaa"};
    fprintf(stderr, "Tenon NGX: %s%s %ux%u -> %ux%u mode=%s\n", index == 5 ? "DLAA" : "DLSS",
            rr ? " + RR" : "", w, h, ow, oh, modes[index - 1]);
    return true;
}
