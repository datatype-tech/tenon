#ifndef __wasm__
#include "monitor.h"
#include "neural.h"
#include "desktop.h"
#include "panel.h"
#include "inspect.h"
#include "trace.h"
#include "screen.h"
#include "sampling.h"
#include "velocity.h"
#include "../../native/pages.h"
#include <math.h>
#include <stdio.h>

enum { CARD_W = 306, CARD_H = 276, MINT = 0x74dac3, CORAL = 0xff9479 };
static int64_t face;
static uint32_t* original;
static size_t capacity;

static void graph(const GraphicsPanel* p) {
    double target = 1000.0 / 60, scale = fmax(target * 2, metrics.p95 * 1.2);
    panel_round(p, 17, 66, 272, 43, 4, 0x080b10, 195);
    for (int i = 0; i < metrics.samples; ++i) {
        double ms = metrics.work[i];
        int height = high(1, (int)round(40 * fmin(1, ms / scale)));
        int color = ms > 2 * target ? CORAL : ms > target ? GOLD : MINT;
        panel_box(p, 18 + 3 * (i + HISTORY - metrics.samples), 108 - height, 2, height, color, 232);
    }
    int y = 108 - high(1, (int)round(40 * target / scale));
    for (int x = 18; x < 288; x += 6)
        panel_box(p, x, y, 3, 1, WHITE, 154);
}

static void gpu_row(const GraphicsPanel* p) {
    static const char* const names[] = {"RT", "Fill", "Post"};
    panel_text(p, 18, 250, 11, MINT, "GPU ms", 0);
    for (int i = 0; i < 3; ++i) {
        int x = 76 + i * 73;
        panel_text(p, x, 250, 11, MUTED, names[i], 0);
        char value[24] = "-";
        if (metrics.gpu_mask & (1u << i))
            snprintf(value, sizeof value, metrics.gpu[i] < 100 ? "%.1f" : "%.0f", metrics.gpu[i]);
        panel_text(p, x + 66, 250, 11, WHITE, value, 2);
    }
}

static void draw(const GraphicsPanel* p, bool hold, int extra) {
    metrics.p95 = port_metrics_p95();
    char line[80];
    panel_round(p, 0, 0, CARD_W, CARD_H + extra, 13, 0x10141b, 231);
    panel_round(p, 18, 16, 7, 7, 3, hold ? GOLD : MINT, 255);
    panel_text(p, 35, 25, 13, WHITE, screen.hardware ? "VULKAN  /  RT" : "CPU  /  RT", 0);
    snprintf(line, sizeof line, "%s#%d", hold ? "HOLD   " : "", metrics.frame + 1);
    panel_text(p, 288, 25, 12, hold ? GOLD : MUTED, line, 2);
    if (metrics.fps > 0 && !hold)
        snprintf(line, sizeof line, "%.1f FPS", metrics.fps);
    else
        strcpy(line, "-- FPS");
    panel_text(p, 18, 55, 22, WHITE, line, 0);
    snprintf(line, sizeof line, "P95   %.1f ms", metrics.p95);
    panel_text(p, 288, 54, 14, GOLD, line, 2);
    graph(p);
    static const char* const title[STAGES] = {"Scene", "BVH", "Trace", "HUD"};
    for (int i = 0; i < STAGES; ++i) {
        int x = 18 + (i % 2) * 144, y = 130 + (i / 2) * 21;
        panel_text(p, x, y, 12, MUTED, title[i], 0);
        snprintf(line, sizeof line, "%.1f ms", metrics.ms[i]);
        panel_text(p, x + 126, y, 12, i == 2 ? MINT : WHITE, line, 2);
    }
    panel_box(p, 18, 163, 270, 1, 0x4a525e, 206);
    TraceGrid g = trace_grid();
    if (neural.active && !port_channel) {
        g.columns = neural.width;
        g.rows = neural.height;
    }
    snprintf(line, sizeof line, "%d x %d", screen.width, screen.height);
    panel_text(p, 18, 184, 13, WHITE, line, 0);
    snprintf(line, sizeof line, "%d x %d rays", g.columns, g.rows);
    panel_text(p, 288, 184, 13, WHITE, line, 2);
    snprintf(line, sizeof line, "%d tri   %d nodes", world.count, world.nodes_used);
    panel_text(p, 18, 206, 12, MUTED, line, 0);
    if (metrics.cached || metrics.tracking)
        strcpy(line, metrics.cached        ? "Cached"
                     : !velocity_ready()   ? "Camera"
                     : previous_view.fixed ? "Objects"
                                           : "Scene+Cam");
    else
        snprintf(line, sizeof line, "Pass %d/%d", metrics.pass, metrics.passes);
    panel_text(p, 288, 206, 12, MINT, line, 2);
    int total = (int)tenon_pages_total(0);
    if (neural.active && !port_channel)
        snprintf(line, sizeof line, "%s    #%llu    %llu resets", port_aa_label(),
                 (unsigned long long)neural.evaluations, (unsigned long long)neural.resets);
    else if (total)
        snprintf(line, sizeof line, "Pages  %d/%d    %d KiB    %d pending",
                 (int)tenon_pages_total(4), total, (int)(tenon_pages_total(2) / 1024),
                 (int)tenon_pages_total(8));
    else
        snprintf(line, sizeof line, "%s     AF %dx     FX %d     %s", port_aa_label(),
                 config[ANISOTROPY], config[EFFECTS], port_looks[config[FILTER]]);
    panel_text(p, 18, 228, 12, MUTED, line, 0);
    if (metrics.gpu_mask)
        gpu_row(p);
    if (screen.hardware && metrics.buffers.total) {
        snprintf(line, sizeof line, "Buffers   %.1f MiB     Write   %.0f KiB",
                 metrics.buffers.total / 1048576., ceil(metrics.buffers.written / 1024.));
        panel_text(p, 18, 228 + extra - (port_script_brief[0] ? 22 : 0), 11, MUTED, line, 0);
    }
    if (port_script_brief[0]) {
        snprintf(line, sizeof line, "%.34s", port_script_brief);
        panel_text(p, 18, 228 + extra, 11, MINT, line, 0);
    }
    panel_box(p, 18, 240 + extra, 270, 1, 0x4a525e, 206);
    panel_text(p, 18, 261 + extra, 12, GOLD, hold ? "F6  Run    F7  Step" : "F6  Hold    F7  Step",
               0);
    snprintf(line, sizeof line, "F9  %s", port_channels[port_channel]);
    panel_text(p, 288, 261 + extra, 12, WHITE, line, 2);
}

/** Both window backends present synchronously. Preserve just the painted
 * rectangle so the debug HUD never enters captures or a subsequent frame. */
bool port_display(bool hold) {
    if (!port_debug)
        return port_present();
    if (!face)
        face = tenon_screen_font("tenon/panel/Latin.ttf");
    GraphicsPanel p = {.latin = face};
    p.scale = fminf(2.5f, fmaxf(.8f, screen.height / 640.f));
    bool inspect = hold && (unsigned)input.x < (unsigned)screen.width &&
                   (unsigned)input.y < (unsigned)screen.height;
    int extra = (metrics.gpu_mask ? 22 : 0) + (screen.hardware && metrics.buffers.total ? 22 : 0);
    if (port_script_brief[0])
        extra += 22;
    int height = CARD_H + extra + (inspect ? PROBE_HEIGHT + 8 : 0);
    p.scale = fminf(p.scale, fminf(screen.width / 342.f, screen.height / (height + 9.f) * .85f));
    p.w = panel_px(&p, CARD_W);
    p.h = panel_px(&p, height);
    p.x = panel_px(&p, 18);
    p.y = screen.height / 7;
    size_t count = (size_t)p.w * p.h;
    if (count > capacity) {
        uint32_t* pixels = realloc(original, count * sizeof(*pixels));
        if (!pixels)
            return port_present();
        original = pixels;
        capacity = count;
    }
    uint32_t* start = screen.pixels + p.y * screen.width + p.x;
    size_t bytes = p.w * sizeof(uint32_t);
    for (int y = 0; y < p.h; ++y)
        memcpy(original + p.w * y, start + screen.width * y, bytes);
    draw(&p, hold, extra);
    if (inspect)
        panel_probe(&p, CARD_H + extra + 8);
    bool ok = inspect ? panel_mark(&p) : port_present();
    for (int y = 0; y < p.h; ++y)
        memcpy(start + screen.width * y, original + p.w * y, bytes);
    return ok;
}

void port_display_release(void) {
    tenon_screen_release(face);
    face = capacity = 0;
    free(original);
    original = NULL;
}
#endif
