#ifndef __wasm__
#include "panel.h"
#include "neural.h"
#include "storage.h"
#include "../../native/render/dlss_plan.h"
#include <stdio.h>

/** Store only explicit menu changes. A driver's temporary fallback must not rewrite them. */
static const char path[] = "saves/tenon-dlss.v1";
enum { MODE, RAY, SR_HINT, RR_HINT, RENDER, FACTOR, DISPLAY, LATENCY, FIELDS };

static bool valid_rate(int n) {
    return !n || (n >= 30 && n <= 1000);
}

static bool valid(const int* v) {
    if (v[MODE] > 5 || v[RAY] > 1 || v[LATENCY] > 3 || v[FACTOR] == 1 || v[FACTOR] > 6 ||
        !dlss_hint(false, v[SR_HINT]) || !dlss_hint(true, v[RR_HINT]) || !valid_rate(v[RENDER]) ||
        !valid_rate(v[DISPLAY]))
        return false;
    if ((v[RENDER] && v[MODE] == 5) || (v[DISPLAY] && v[FACTOR] != -1))
        return false;
    return v[MODE] || !(v[RAY] || v[RENDER] || v[FACTOR]);
}

/** A partial file or an unsupported option invalidates the entire set. */
static bool read_settings(int* v) {
    char bytes[96], *next = bytes;
    int size = port_fetch(path, bytes, sizeof bytes - 1);
    if (size <= 0)
        return false;
    bytes[size] = 0;
    for (int i = 0; i < FIELDS; ++i) {
        char* end;
        long n = strtol(next, &end, 10);
        char separator = (i == FIELDS - 1) ? '\n' : ' ';
        if (next == end || *end != separator || n < (i == FACTOR ? -1 : 0) || n > 1000)
            return false;
        v[i] = (int)n;
        next = end + 1;
    }
    return next == bytes + size && valid(v);
}

void panel_save_tuning(void) {
    char bytes[96];
    int n = snprintf(
        bytes, sizeof bytes, "%u %d %u %u %u %d %u %u\n", neural.active ? neural.preset : 0,
        neural.active && neural.rr, neural.sr_model, neural.rr_model,
        neural.active ? neural.target : 0, neural.active ? neural.generation : 0,
        neural.active && neural.generation == -1 ? neural.frame_target : 0, neural.latency);
    if (n <= 0 || n >= (int)sizeof bytes || !port_store(path, bytes, n))
        fputs("Tenon: DLSS settings applied for this session only\n", stderr);
}

/** Retry the original project profile on a different device, module or driver.
 * Startup arguments, project restrictions and deterministic runs take precedence.
 */
int panel_start_renderer(const char* title) {
    int v[FIELDS];
    if (!panel_load_tuning() || !neural.allowed || neural.required || neural.info ||
        renderer == 1 || !read_settings(v))
        return port_start_renderer(title);
    NeuralOptions project = neural;
    neural.active = v[MODE] != 0;
    neural.required = neural.active;
    neural.preset = neural.active ? (unsigned)v[MODE] : 1;
    neural.rr = v[RAY] != 0;
    neural.sr_model = (unsigned)v[SR_HINT];
    neural.rr_model = (unsigned)v[RR_HINT];
    neural.target = (unsigned)v[RENDER];
    neural.generation = v[FACTOR];
    neural.frame_target = (unsigned)v[DISPLAY];
    neural.latency = (unsigned)v[LATENCY];
    neural.explicit_latency = neural.latency > 1;
    int ready = port_start_renderer(title);
    if (ready == 1)
        return ready;
    port_display_retry();
    neural = project;
    fputs("Tenon: saved DLSS profile unavailable, retrying project settings\n", stderr);
    return port_start_renderer(title);
}
#endif
