#ifndef __wasm__
#include "panel.h"
#include "neural.h"
#include "inspect.h"
#include "screen.h"
#include <math.h>
#include <stdio.h>

static const char* localized(const GraphicsPanel* p, const char* english, const char* han) {
    return p->en ? english : han;
}
static const char* title(const GraphicsPanel* p, int row) {
    if (p->advanced)
        return panel_tuning_name(p, row);
    static const char* en[] = {"Ray width",    "Anti-aliasing", "Anisotropy", "Effects",
                               "Image filter", "Intensity",     "Debug view"};
    static const char* zh[] = {"射线宽度", "抗锯齿",   "各向异性过滤", "画面特效",
                               "镜头滤镜", "滤镜强度", "调试视图"};
    return p->en ? en[row] : zh[row];
}
static const char* label(const GraphicsPanel* p, int row) {
    if (p->advanced)
        return panel_tuning_label(p, row);
    const char* off = localized(p, "Off", "关闭");
    const char* aa[] = {off, "FXAA", "TAA", "SSAA 2x", "SSAA 4x"};
    const char* quality[] = {off, localized(p, "Medium", "标准"), localized(p, "High", "高")};
    const char* looks[] = {off, "Convex", "Vignette", "Mono", "Cinema", "Warm", "Cool", "Sepia"};
    const char* styles[] = {off, "凸透镜", "暗角", "黑白", "胶片", "暖色", "冷色", "怀旧"};
    const char* views[] = {"Beauty",   "Albedo", "Normals",   "Depth",   "Roughness",
                           "Metallic", "AO",     "Triangles", "Objects", "Materials",
                           "UV 0",     "UV 1",   "Emission",  "Opacity"};
    const char* layers[] = {"最终画面",   "反照率",     "法线",   "深度",     "粗糙度",
                            "金属度",     "环境遮蔽",   "三角形", "物体编号", "材质编号",
                            "纹理坐标 0", "纹理坐标 1", "自发光", "不透明度"};
    _Static_assert(sizeof views / sizeof *views == VIEW_COUNT &&
                       sizeof layers / sizeof *layers == VIEW_COUNT,
                   "Missing view labels");
    static char number[32];
    int n = p->value[row];
    switch (row) {
    case RESOLUTION:
        if (p->tuning[DLSS_MODE]) {
            if (!neural.active || (unsigned)p->tuning[DLSS_MODE] != neural.preset)
                return localized(p, "Auto", "自动");
            snprintf(number, sizeof number, "%u x %u", neural.width, neural.height);
            return number;
        }
        if (!n)
            return localized(p, "Auto", "自动");
        if (n < 0)
            return localized(p, "Native", "原生");
        snprintf(number, sizeof(number), "%d px", n);
        break;
    case SAMPLING:
        if (p->tuning[DLSS_MODE])
            return p->tuning[DLSS_MODE] == 5 ? (p->tuning[DLSS_RAYS] ? "DLAA + RR" : "DLAA")
                                             : (p->tuning[DLSS_RAYS] ? "DLSS + RR" : "DLSS");
        return aa[n];
    case TEXTURE:
        if (n == 1)
            return off;
        snprintf(number, sizeof(number), "%dx", n);
        break;
    case QUALITY:
        return quality[n];
    case LOOK:
        return p->en ? looks[n] : styles[n];
    case CHANNEL:
        return p->en ? views[n] : layers[n];
    case AMOUNT:
        snprintf(number, sizeof(number), "%d%%", n);
        break;
    }
    return number;
}

static void row(const GraphicsPanel* p, int i) {
    int y = FIRST_ROW + i * ROW_H;
    bool chosen = i == p->row, enabled = p->advanced || i != AMOUNT || p->value[LOOK];
    bool locked = panel_locked(p, i);
    int tint = !enabled || locked ? 0x737780 : chosen ? GOLD : WHITE;
    if (chosen) {
        panel_round(p, 14, y + 2, PANEL_W - 28, ROW_H - 4, 8, 0x40362c, 245);
        panel_round(p, 14, y + 12, 3, ROW_H - 24, 1, GOLD, 255);
    } else if (i + 1 != p->row && i + 1 < ROWS) {
        panel_box(p, 31, y + ROW_H - 1, PANEL_W - 62, 1, 0x37383c, 190);
    }
    panel_text(p, 31, y + 31, p->en && p->advanced ? 14 : 17, tint, title(p, i), 0);
    panel_text(p, 296, y + 31, p->en && p->advanced ? 15 : 17, tint, label(p, i), 1);
    if (locked)
        return;
    panel_text(p, 210, y + 31, 17, tint, "<", 1);
    panel_text(p, 381, y + 31, 17, tint, ">", 1);
}

/** Read the last submitted dimensions, not the next estimate from the resolution controller. */
static void status_line(const GraphicsPanel* p) {
    if (p->rejected) {
        panel_text(p, 31, 76, 14, GOLD,
                   localized(p, "Unavailable. Previous settings restored.", "已恢复之前的画面设置"),
                   0);
        return;
    }
    char detail[80];
    if (p->advanced && neural.active && neural.width && neural.height && !port_channel) {
        snprintf(detail, sizeof detail, "%s  %ux%u > %dx%d", localized(p, "Active", "当前"),
                 neural.width, neural.height, screen.width, screen.height);
        if (neural.generation && neural.frame_limit) {
            char cap[40];
            snprintf(cap, sizeof cap, localized(p, "FG  %ux / max %ux", "帧生成  %ux / 上限 %ux"),
                     neural.multiplier, neural.frame_limit);
            panel_status(p, 76, detail, cap);
            return;
        }
    } else {
        snprintf(detail, sizeof detail, "%s     %d x %d", screen.hardware ? "Vulkan" : "CPU",
                 screen.width, screen.height);
    }
    panel_text(p, 31, 76, 13, MUTED, detail, 0);
}

void panel_draw(const GraphicsPanel* p) {
    tenon_screen_fill(1, 0, 0, screen.width, screen.height, 0x090c12, 90);
    panel_round(p, -4, 3, PANEL_W + 8, PANEL_H + 6, 22, 0, 50);
    panel_round(p, 0, 0, PANEL_W, PANEL_H, 20, 0x626268, 240);
    panel_round(p, 1, 1, PANEL_W - 2, PANEL_H - 2, 19, INK, 250);
    panel_text(p, 31, 45, 26, WHITE, p->advanced ? "DLSS" : localized(p, "Graphics", "画面设置"),
               0);
    if (p->has_ngx) {
        char tab[32];
        const char* button = input.device >= 3 ? (input.device == 3 ? "TRI" : "Y") : "Tab";
        snprintf(tab, sizeof tab, "%s  /  %s", button, p->advanced ? "RT" : "DLSS");
        panel_round(p, 255, 19, 139, 36, 6, 0x40362c, 255);
        panel_text(p, 325, 43, 14, GOLD, tab, 1);
    } else
        panel_text(p, PANEL_W - 31, 43, 14, GOLD, "TENON   /   RT", 2);
    status_line(p);
    panel_box(p, 31, 93, PANEL_W - 62, 1, 0x404146, 255);
    for (int i = 0; i < ROWS; i++)
        row(p, i);
    bool pad = input.device >= 3;
    panel_round(p, 23, FOOTER + 10, 178, 52, 10, 0x343639, 255);
    panel_round(p, 215, FOOTER + 10, 184, 52, 10, GOLD, 255);
    panel_text(p, 63, FOOTER + 42, 13, MUTED, pad ? (input.device == 3 ? "O" : "B") : "Esc", 1);
    panel_text(p, 135, FOOTER + 42, 17, WHITE, localized(p, "Cancel", "取消"), 1);
    panel_text(p, 258, FOOTER + 42, 13, 0x694c25, pad ? (input.device == 3 ? "X" : "A") : "Enter",
               1);
    panel_text(p, 333, FOOTER + 42, 17, INK, localized(p, "Apply", "应用"), 1);
}
#endif
