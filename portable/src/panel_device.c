#ifndef __wasm__
#include "panel.h"
#include "neural.h"
#include "review.h"
#ifdef TENON_COMPUTE
#include "../vk/live.h"
#include <stdio.h>

/** Keep validation runs immutable and leave CPU-only or module-free installations unchanged. */
bool panel_available(void) {
    return screen.hardware && neural.allowed && !headless && !neural.info && !port_review_path &&
           (neural.active || live_present());
}

static bool changed(const NeuralOptions* next) {
    if (next->active != neural.active || next->latency != neural.latency)
        return true;
    if (!next->active)
        return false;
    return next->preset != neural.preset || next->target != neural.target ||
           next->rr != neural.rr || next->generation != neural.generation ||
           next->frame_target != neural.frame_target ||
           (next->rr ? next->rr_model != neural.rr_model : next->sr_model != neural.sr_model);
}

static NeuralOptions proposed(const GraphicsPanel* p) {
    const int* v = p->tuning;
    NeuralOptions next = neural;
    next.active = v[DLSS_MODE] != 0;
    next.preset = next.active ? (unsigned)v[DLSS_MODE] : 1;
    next.rr = next.active && v[DLSS_RAYS];
    next.sr_model = p->sr;
    next.rr_model = p->rr;
    next.target = next.active && next.preset != 5 ? (unsigned)v[DLSS_RATE] : 0;
    next.generation = next.active ? v[FRAME_MODE] : 0;
    next.frame_target = next.generation == -1 ? (unsigned)v[FRAME_RATE] : 0;
    next.latency = (unsigned)v[REFLEX];
    next.explicit_latency = next.latency > 1;
    next.frame_limit = next.width = next.height = 0;
    next.minimum_width = next.minimum_height = 0;
    next.hud_alpha = false;
    next.hud_pixels = next.generated = 0;
    next.multiplier = 1;
    next.generation_ms = 0;
    next.interrupted = true;
    return next;
}

/** A rate-only edit does not alter any image, descriptor, model or extension. */
static void rates(const NeuralOptions* next) {
    neural.target = live.resolution.target = next->target;
    live.resolution.samples = 0;
    live.resolution.mean = 0;
    neural.generation = next->generation;
    neural.frame_target = next->frame_target;
    neural.interrupted = true;
    live.first = true;
}

static bool compatible(const NeuralOptions* next) {
    return neural.active && next->active && neural.rr == next->rr &&
           neural.latency == next->latency && (neural.generation == 0) == (next->generation == 0);
}

/** Match the narrowest reconfiguration to the requested change.
 * @return The applied path, or NULL if the caller must restore the prior settings.
 */
static const char* update(NeuralOptions next, bool reuse, bool strict) {
    if (reuse) {
        if (next.generation > (int)neural.frame_limit)
            return NULL;
        if (next.preset == neural.preset && (next.target == 0) == (neural.target == 0) &&
            (next.rr ? next.rr_model == neural.rr_model : next.sr_model == neural.sr_model)) {
            rates(&next);
            return "rate";
        }
        if (vk.DeviceWaitIdle(vk.device) != VK_SUCCESS) {
            live.ready = false;
            return NULL;
        }
        next.frame_limit = neural.frame_limit;
        neural = next;
        return live_rebuild() ? "feature" : NULL;
    }
    port_compute_stop();
    neural = next;
    return port_compute_start(strict || next.active || port_vulkan_window) ? "device" : NULL;
}

/** The window and game stay live. Negotiate Vulkan extensions only when necessary.
 * Restore the prior graphics settings if negotiation or NGX creation fails.
 * @return 1 to commit, 0 to remain in the menu, -1 if both devices failed.
 */
int panel_reconfigure(GraphicsPanel* p) {
    if (!p->has_ngx)
        return 1;
    NeuralOptions next = proposed(p);
    if (!changed(&next))
        return 1;
    NeuralOptions previous = neural;
    bool strict = vk.strict;
    double start = port_seconds();
    bool reuse = compatible(&next);
    const char* path = update(next, reuse, strict);
    if (path) {
        fprintf(stderr,
                "Tenon | Applied DLSS=%u RR=%d target=%u generation=%d Reflex=%u path=%s ms=%.3f\n",
                neural.active ? neural.preset : 0, neural.rr, neural.target, neural.generation,
                neural.latency, path, (port_seconds() - start) * 1000);
        fflush(stderr);
        return 1;
    }
    neural = previous;
    neural.interrupted = true;
    bool restored = reuse && (live.ready || live_rebuild());
    if (reuse && !restored)
        port_compute_stop();
    if (!restored && !port_compute_start(strict)) {
        fputs("Tenon: unable to restore the graphics device\n", stderr);
        return -1;
    }
    p->advanced = p->rejected = true;
    panel_tuning(p);
    fputs("Tenon: restored previous graphics device\n", stderr);
    fflush(stderr);
    return 0;
}
#else
bool panel_available(void) {
    return false;
}
int panel_reconfigure(GraphicsPanel* p) {
    (void)p;
    return 1;
}
#endif
#endif
