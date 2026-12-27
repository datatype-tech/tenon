#ifndef __wasm__
#include "panel.h"
#include "screen.h"
#include <math.h>
#include <stdio.h>

enum { WHITE = 0xf6f4f0, MUTED = 0xaeb3bd, GOLD = 0xf3c882, INK = 0x151619 };
static const GraphicsPanel* p;
static int px(int x) {
    return (int)roundf(x * p->scale);
}
static void box(int x, int y, int w, int h, int c, int a) {
    tenon_screen_fill(1, p->x + px(x), p->y + px(y), p->x + px(x + w), p->y + px(y + h), c, a);
}
static void rounded(int x, int y, int w, int h, int r, int color, int alpha) {
    int radius = px(r);
    int left = p->x + px(x), right = p->x + px(x + w);
    int top = p->y + px(y), bottom = p->y + px(y + h);
    tenon_screen_fill(1, left, top + radius, right, bottom - radius, color, alpha);
    for (int i = 0; i < radius; i++) {
        float dy = radius - i - .5f;
        int inset = radius - (int)roundf(sqrtf(radius * radius - dy * dy));
        tenon_screen_fill(1, left + inset, top + i, right - inset, top + i + 1, color, alpha);
        tenon_screen_fill(1, left + inset, bottom - i - 1, right - inset, bottom - i, color, alpha);
    }
}

// A run uses a single face. Localized labels are pure Han; measurements,
// keyboard hints and names of anti-aliasing modes use the Latin face.
static void text(int x, int y, int size, int color, const char* s, int align) {
    int64_t id = (unsigned char)*s >= 128 ? p->han : p->latin;
    int count = tenon_screen_shape(id, s, high(1, px(size)));
    int line = p->y + px(y);
    int pos = (p->x + px(x)) * 64 - align * 32 * tenon_screen_advance(id);
    for (int i = 0; i < count; i++) {
        if (!tenon_screen_glyph(id, i))
            continue;
        int left = (pos + 32) / 64 + tenon_screen_metric(id, 0);
        int top = line + tenon_screen_metric(id, 1);
        tenon_screen_stamp(1, id, left, top, 0, 0, screen.width, screen.height, color, 255);
        pos += tenon_screen_metric(id, 4);
    }
}
static const char* localized(const char* english, const char* han) {
    return p->en ? english : han;
}
static const char* title(int row) {
    static const char* en[] = {"Ray width",    "Anti-aliasing", "Anisotropy", "Effects",
                               "Image filter", "Intensity",     "Debug view"};
    static const char* zh[] = {"射线宽度", "抗锯齿",   "各向异性过滤", "画面特效",
                               "镜头滤镜", "滤镜强度", "调试视图"};
    return p->en ? en[row] : zh[row];
}
static const char* label(int row) {
    const char* off = localized("Off", "关闭");
    const char* aa[] = {off, "FXAA", "TAA", "SSAA 2x", "SSAA 4x"};
    const char* quality[] = {off, localized("Medium", "标准"), localized("High", "高")};
    const char* looks[] = {off, "Convex", "Vignette", "Mono", "Cinema", "Warm", "Cool", "Sepia"};
    const char* styles[] = {off, "凸透镜", "暗角", "黑白", "胶片", "暖色", "冷色", "怀旧"};
    const char* views[] = {"Beauty",    "Albedo",   "Normals", "Depth",
                           "Roughness", "Metallic", "AO",      "Triangles"};
    const char* layers[] = {"最终画面", "反照率", "法线",     "深度",
                            "粗糙度",   "金属度", "环境遮蔽", "三角形"};
    static char number[32];
    int n = p->value[row];
    switch (row) {
    case RESOLUTION:
        if (!n)
            return localized("Auto", "自动");
        if (n < 0)
            return localized("Native", "原生");
        snprintf(number, sizeof(number), "%d px", n);
        break;
    case SAMPLING:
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

static void row(int i) {
    int y = FIRST_ROW + i * ROW_H;
    bool chosen = i == p->row, enabled = i != AMOUNT || p->value[LOOK];
    int tint = !enabled ? 0x737780 : chosen ? GOLD : WHITE;
    if (chosen) {
        rounded(14, y + 2, PANEL_W - 28, ROW_H - 4, 8, 0x40362c, 245);
        rounded(14, y + 12, 3, ROW_H - 24, 1, GOLD, 255);
    } else if (i + 1 != p->row && i + 1 < ROWS) {
        box(31, y + ROW_H - 1, PANEL_W - 62, 1, 0x37383c, 190);
    }
    text(31, y + 31, 17, tint, title(i), 0);
    text(296, y + 31, 17, tint, label(i), 1);
    text(210, y + 31, 17, tint, "<", 1);
    text(381, y + 31, 17, tint, ">", 1);
}

void panel_draw(const GraphicsPanel* panel) {
    p = panel;
    tenon_screen_fill(1, 0, 0, screen.width, screen.height, 0x090c12, 90);
    rounded(-4, 3, PANEL_W + 8, PANEL_H + 6, 22, 0, 50);
    rounded(0, 0, PANEL_W, PANEL_H, 20, 0x626268, 240);
    rounded(1, 1, PANEL_W - 2, PANEL_H - 2, 19, INK, 250);
    text(31, 45, 26, WHITE, localized("Graphics", "画面设置"), 0);
    text(PANEL_W - 31, 43, 14, GOLD, "TENON   /   RT", 2);
    char detail[80];
    snprintf(detail, sizeof(detail), "%s     %d x %d", screen.hardware ? "Vulkan" : "CPU",
             screen.width, screen.height);
    text(31, 76, 14, MUTED, detail, 0);
    box(31, 93, PANEL_W - 62, 1, 0x404146, 255);
    for (int i = 0; i < ROWS; i++)
        row(i);
    bool pad = input.device >= 3;
    rounded(23, FOOTER + 10, 178, 52, 10, 0x343639, 255);
    rounded(215, FOOTER + 10, 184, 52, 10, GOLD, 255);
    text(63, FOOTER + 42, 13, MUTED, pad ? (input.device == 3 ? "O" : "B") : "Esc", 1);
    text(135, FOOTER + 42, 17, WHITE, localized("Cancel", "取消"), 1);
    text(258, FOOTER + 42, 13, 0x694c25, pad ? (input.device == 3 ? "X" : "A") : "Enter", 1);
    text(333, FOOTER + 42, 17, INK, localized("Apply", "应用"), 1);
}
#endif
