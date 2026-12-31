#ifndef __wasm__
#include "desktop.h"
#include "neural.h"
#include "panel.h"
#include "budget.h"
#include "trace.h"
#include "inspect.h"
#include "../../native/pages.h"
#include <stdio.h>

static bool autosize, adaptive, native, requested_auto;
static double start;
static RayBudget budget;

void port_default_size(void) {
    if (!config[WIDTH] && !config[HEIGHT])
        config[WIDTH] = port_default_width();
    autosize = !headless && !limit && !config[WIDTH] && !config[HEIGHT];
    if (!config[WIDTH] && !config[HEIGHT]) {
        config[WIDTH] = 800;
        config[HEIGHT] = 450;
    } else if (!config[WIDTH])
        config[WIDTH] = (config[HEIGHT] * 16 + 4) / 9;
    else if (!config[HEIGHT])
        config[HEIGHT] = (config[WIDTH] * 9 + 8) / 16;
}

Box2 port_window_size(int w, int h) {
    if (!autosize || w <= 0 || h <= 0)
        return (Box2){0, 0, screen.width, screen.height};
    /** Window units may be logical. Use the actual pixel count for the HUD
     * once the window has been created, including fullscreen transitions. */
    int width = low(1600, high(320, low(w, h * 16 / 9) * 4 / 5 / 16 * 16));
    return (Box2){0, 0, width, width * 9 / 16};
}

int port_ray_setting(void) {
    return requested_auto ? 0 : native ? -1 : config[RAY_WIDTH];
}

void port_video_defaults(void) {
    requested_auto = config[RAY_WIDTH] == 0;
    adaptive = !neural.active && requested_auto && !headless && !limit;
    native = config[RAY_WIDTH] < 0 || (!adaptive && !config[RAY_WIDTH]);
    budget = ray_budget(screen.width, screen.hardware);
    if (adaptive)
        config[RAY_WIDTH] = budget.width;
    if (native)
        config[RAY_WIDTH] = screen.width;
}

static int remap(int x, int previous, int size) {
    return x < 0 ? x : (int)((x + .5) * size / previous);
}

static void resize(double now, bool first) {
    static int pending;
    static double changed;
    Box2 box = port_client_area();
    if (box.w <= 0 || box.h <= 0)
        return;
    int w = low(2560, high(320, (low(box.w, box.h * 16 / 9) + 15) / 16 * 16));
    int h = w * 9 / 16;
    if (w != pending) {
        pending = w;
        changed = now;
    }
    if (w == screen.width || (!first && now - changed < .14))
        return;
    int x = screen.width, y = screen.height;
    if (!port_resize(w, h)) {
        changed = now + 3;
        return;
    }
    input.x = remap(input.x, x, w);
    input.y = remap(input.y, y, h);
    input.origin_x = remap(input.origin_x, x, w);
    input.origin_y = remap(input.origin_y, y, h);
    config[WIDTH] = w;
    config[HEIGHT] = h;
    if (native)
        config[RAY_WIDTH] = w;
    if (adaptive)
        budget = ray_budget(w, screen.hardware);
}

void port_video_begin(bool first) {
    if (headless)
        return;
    if (autosize)
        resize(port_seconds(), first);
    if (!adaptive)
        return;
    if (budget.gpu != screen.hardware)
        budget = ray_budget(screen.width, screen.hardware);
    config[RAY_WIDTH] = budget.width;
    start = port_seconds();
}

void port_video_end(bool paused) {
    if (!adaptive)
        return;
    frame_cost(&budget, (port_seconds() - start) * 1000,
               !paused && !port_channel && !trace_stationary);
}
void port_stats(const char* caption, int frames, bool hold, bool force) {
    static int last_frame;
    static double baseline;
    if (headless)
        return;
    double now = port_seconds(), elapsed = now - baseline;
    if (!force && elapsed < 0.4)
        return;
    if (port_debug || hold || force) {
        const double fps = baseline && elapsed > 0 ? (frames - last_frame) / elapsed : 0;
        char text[480];
        snprintf(text, sizeof text,
                 "%s  |  %s  %dx%d  %d rays  |  %.1f FPS  |  #%d%s  |  %s  %s  %s AF%dx FX%d",
                 caption, screen.hardware ? "Vulkan RT" : "CPU RT", screen.width, screen.height,
                 neural.active && !port_channel ? (int)neural.width
                                                : low(screen.width, config[RAY_WIDTH]),
                 fps, frames, hold ? "  HOLD" : "", port_aa_label(), port_looks[config[FILTER]],
                 port_channels[port_channel], config[ANISOTROPY], config[EFFECTS]);
        int pages = (int)tenon_pages_total(0);
        if (pages) {
            size_t n = strlen(text);
            snprintf(text + n, sizeof text - n, "  |  Pages %d/%d  %d KiB  pending %d",
                     (int)tenon_pages_total(4), pages, (int)(tenon_pages_total(2) / 1024),
                     (int)tenon_pages_total(8));
        }
        port_caption(text);
    }
    baseline = now;
    last_frame = frames;
}

#endif
