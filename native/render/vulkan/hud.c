#include "display.h"
#include "present.h"
#include <stdlib.h>
#ifdef TENON_NGX
#include "generation.h"
#endif

HudQueue* hud_queue(const Frame* f) {
    if (!f || !f->completed || !f->display_ready || !f->device_output || f->display_pass ||
        !f->gpu || !f->gpu->guides)
        return NULL;
    ToneMap* t = f->gpu->guides->display;
    return t && t->ready && t->layers.recording ? &t->layers : NULL;
}

bool hud_begin(Frame* f) {
    if (!present_enabled(f->gpu) || f->display_fxaa || (f->display_style && f->display_strength) ||
        getenv("TENON_DLSS_CPU_HUD"))
        return false;
    return hud_reset(&f->gpu->guides->display->layers, f->resolved_width, f->resolved_height);
}

/** Defer the first transfer until an actual host consumer requests RGB.
 * The CPU replay also restores NGX's pre-overlay background and the coverage plane. */
bool screen_host(const Frame* f) {
    HudQueue* q = hud_queue(f);
    if (!q)
        return true;
    if (!display_read_rgb(f))
        return false;
    uint8_t* alpha = NULL;
#ifdef TENON_NGX
    generation_background(f);
    alpha = generation_coverage(f);
#endif
    hud_replay(q, f->display, alpha);
    q->recording = false;
    return true;
}

/** A successful reservation with a null payload selects the ordinary CPU paint path. */
bool hud_reserve(const Frame* f, int x0, int y0, int x1, int y1, int kind, uint32_t color,
                 uint32_t** payload) {
    HudQueue* q = hud_queue(f);
    *payload = q ? hud_add(q, x0, y0, x1, y1, kind, color) : NULL;
    return !q || *payload || screen_host(f);
}
