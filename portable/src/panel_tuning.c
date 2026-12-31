#ifndef __wasm__
#include "panel.h"
#include "neural.h"
#include <stdio.h>

/** Preserve focus on each page across keyboard, mouse and gamepad navigation. */
void panel_tab(GraphicsPanel* p) {
    int prior = p->row;
    p->row = p->prior_row;
    p->prior_row = prior;
    p->advanced = !p->advanced;
    p->rejected = false;
}

/** Keep this draft separate from the active device until the user presses Apply. */
void panel_tuning(GraphicsPanel* p) {
    p->edited = false;
    p->has_ngx = panel_available();
    p->tuning[DLSS_MODE] = neural.active ? (int)neural.preset : 0;
    p->tuning[DLSS_RAYS] = neural.rr;
    p->tuning[DLSS_RATE] = (int)neural.target;
    p->tuning[FRAME_MODE] = neural.generation;
    p->tuning[FRAME_RATE] = (int)neural.frame_target;
    p->tuning[REFLEX] = (int)neural.latency;
    p->sr = neural.sr_model;
    p->rr = neural.rr_model;
}

bool panel_locked(const GraphicsPanel* p, int row) {
    const int* v = p->tuning;
    if (!p->advanced)
        return v[DLSS_MODE] && (row == RESOLUTION || row == SAMPLING);
    if (row == REFLEX)
        return !port_vulkan_window;
    if (!v[DLSS_MODE])
        return row != DLSS_MODE;
    return (row == DLSS_RATE && v[DLSS_MODE] == 5) || (row == FRAME_RATE && v[FRAME_MODE] != -1);
}

/** Keep a custom startup target until the first edit, then step to its nearest neighbor. */
static int rate(int fps, int step) {
    static const int rates[] = {0,   30,  40,  45,  50,  60,  72,  75,  90,  100, 120, 144,
                                165, 180, 200, 240, 300, 360, 480, 500, 540, 600, 1000};
    int n = (int)(sizeof rates / sizeof *rates);
    for (int i = 0; i < n; ++i) {
        int choice = rates[step > 0 ? i : n - 1 - i];
        if ((choice - fps) * step > 0)
            return choice;
    }
    return step > 0 ? 0 : rates[n - 1];
}

void panel_change(GraphicsPanel* p, int step) {
    p->edited = true;
    int* v = p->tuning;
    int item = v[p->row];
    switch (p->row) {
    case DLSS_MODE:
        v[DLSS_MODE] = (item + step + 6) % 6;
        break;
    case DLSS_RAYS:
        v[DLSS_RAYS] = !item;
        break;
    case DLSS_MODEL: {
        bool ray = v[DLSS_RAYS] != 0;
        unsigned* model = ray ? &p->rr : &p->sr;
        int n = ray ? 4 : 5, first = ray ? 'D' : 'J';
        int index = *model ? (int)*model - first + 1 : 0;
        index = (index + step + n) % n;
        *model = index ? (unsigned)(first + index - 1) : 0;
        break;
    }
    case FRAME_MODE: {
        int index = item < 0 ? 1 : item;
        /** A connected feature has a negotiated limit. Until then the choices are requests. */
        int limit =
            neural.active && neural.generation && neural.frame_limit >= 2 && neural.frame_limit <= 6
                ? (int)neural.frame_limit
                : 6;
        int count = limit + 1;
        index = (index + step + count) % count;
        v[FRAME_MODE] = index == 1 ? -1 : index;
        break;
    }
    case REFLEX:
        v[REFLEX] = (item + step + 4) % 4;
        break;
    default:
        v[p->row] = rate(item, step);
        break;
    }
}

const char* panel_tuning_name(const GraphicsPanel* p, int row) {
    static const char* en[] = {"DLSS",          "Ray reconstruction", "Model hint",
                               "Render target", "Frame generation",   "Display target",
                               "Reflex"};
    static const char* zh[] = {"DLSS",   "光线重建", "模型提示", "渲染帧率",
                               "帧生成", "显示帧率", "Reflex"};
    return p->en ? en[row] : zh[row];
}

const char* panel_tuning_label(const GraphicsPanel* p, int row) {
    const int* v = p->tuning;
    if (panel_locked(p, row))
        return "-";
    static char number[24];
    const char* off = p->en ? "Off" : "关闭";
    const char* on = p->en ? "On" : "开启";
    const char* automatic = p->en ? "Auto" : "自动";
    switch (row) {
    case DLSS_MODE: {
        const char* en[] = {off, "Quality", "Balanced", "Performance", "Ultra perf.", "DLAA"};
        const char* zh[] = {off, "质量", "均衡", "性能", "超级性能", "DLAA"};
        return p->en ? en[v[row]] : zh[v[row]];
    }
    case DLSS_RAYS:
        return v[row] ? on : off;
    case DLSS_MODEL: {
        unsigned model = v[DLSS_RAYS] ? p->rr : p->sr;
        if (!model)
            return p->en ? "Default" : "默认";
        snprintf(number, sizeof number, "%c", (int)model);
        return number;
    }
    case FRAME_MODE:
        if (v[row] <= 0)
            return v[row] ? automatic : off;
        snprintf(number, sizeof number, "%dx", v[row]);
        return number;
    case REFLEX: {
        const char* mode[] = {automatic, off, on, p->en ? "Boost" : "增强"};
        return mode[v[row]];
    }
    default:
        if (!v[row])
            return row == FRAME_RATE ? automatic : (p->en ? "Fixed" : "固定");
        snprintf(number, sizeof number, "%d fps", v[row]);
        return number;
    }
}
#endif
