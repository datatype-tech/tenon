#ifndef __wasm__
#include "inspect.h"
#include "panel.h"
#include "screen.h"
#include <stdio.h>

/** Sample the frozen world's BVH at the tip of the pointer. Formatting
 * intentionally matches the fields of the browser's pixel inspector. */
static void triple(const GraphicsPanel* p, int y, const char* name, const float* v) {
    panel_text(p, 18, y, 12, MUTED, name, 0);
    for (int i = 0; i < 3; ++i) {
        char value[32];
        snprintf(value, sizeof value, "%.4g", v[i]);
        panel_text(p, 146 + 71 * i, y, 12, WHITE, value, 2);
    }
}

void panel_probe(const GraphicsPanel* p, int y) {
    panel_round(p, 0, y, 306, PROBE_HEIGHT, 13, 0x10141b, 236);
    const float* hit = port_probe(input.x, input.y);
    char line[96];
    snprintf(line, sizeof line, "PIXEL    %d, %d", input.x, input.y);
    panel_text(p, 18, y + 23, 13, GOLD, line, 0);
    if (!hit || hit[0] < 0) {
        panel_text(p, 288, y + 23, 12, WHITE, hit ? "No hit" : "Scene changed", 2);
        return;
    }
    snprintf(line, sizeof line, "Z  %.5g", hit[2]);
    panel_text(p, 288, y + 23, 13, WHITE, line, 2);
    snprintf(line, sizeof line, "Tri  %.0f     Mat  %.0f", hit[0], hit[1]);
    panel_text(p, 18, y + 45, 12, WHITE, line, 0);
    snprintf(line, sizeof line, "R %.2f   M %.2f", hit[12], hit[13]);
    panel_text(p, 288, y + 45, 12, MUTED, line, 2);
    panel_box(p, 18, y + 57, 270, 1, 0x4a525e, 206);
    triple(p, y + 77, "World", hit + 3);
    triple(p, y + 98, "Normal", hit + 6);
    triple(p, y + 119, "Albedo", hit + 9);
    triple(p, y + 140, "Emission", hit + 22);
    for (int i = 0; i < 2; i++) {
        snprintf(line, sizeof line, "UV %d", i);
        panel_text(p, 18, y + 160 + 19 * i, 12, MUTED, line, 0);
        snprintf(line, sizeof line, "%.5g     %.5g", hit[18 + 2 * i], hit[19 + 2 * i]);
        panel_text(p, 288, y + 160 + 19 * i, 12, WHITE, line, 2);
    }
    snprintf(line, sizeof line, "Object %.0f", hit[16]);
    panel_text(p, 18, y + 199, 12, GOLD, line, 0);
    snprintf(line, sizeof line, "AO %.2f   A %.2f", hit[25], hit[17]);
    panel_text(p, 288, y + 199, 12, MUTED, line, 2);
}

static void crosshair(int radius, int half, int color) {
    int x = input.x, y = input.y;
    for (int sign = -1; sign <= 1; sign += 2) {
        int a = sign > 0 ? 3 : -radius;
        int b = sign > 0 ? radius + 1 : -2;
        tenon_screen_fill(1, x + a, y - half, x + b, y + half + 1, color, 255);
        tenon_screen_fill(1, x - half, y + a, x + half + 1, y + b, color, 255);
    }
}

/** The pointer can sit outside the card, including at the edge of the
 * framebuffer. Restore its own small rectangle before restoring the card. */
bool panel_mark(const GraphicsPanel* p) {
    int r = low(15, high(6, panel_px(p, 10)));
    int x = high(0, input.x - r), y = high(0, input.y - r);
    int w = low(screen.width, input.x + r + 1) - x;
    int h = low(screen.height, input.y + r + 1) - y;
    uint32_t patch[31 * 31];
    uint32_t* start = screen.pixels + y * screen.width + x;
    size_t bytes = w * sizeof(uint32_t);
    for (int i = 0; i < h; ++i)
        memcpy(patch + i * w, start + i * screen.width, bytes);
    crosshair(r, 1, INK);
    crosshair(r - 1, 0, GOLD);
    bool ok = port_present();
    for (int i = 0; i < h; ++i)
        memcpy(start + i * screen.width, patch + i * w, bytes);
    return ok;
}
#endif
