#include "panel.h"
#include "screen.h"
#include <stdio.h>

#undef NDEBUG
#include <assert.h>

enum { IMAGE_W = 864, IMAGE_H = 90 };
static uint32_t pixels[IMAGE_W * IMAGE_H], reference[IMAGE_W * IMAGE_H];
static unsigned char storage[2][65536];
Surface screen = {.width = IMAGE_W, .height = IMAGE_H, .pixels = pixels};

/** Load exactly the two font subsets that ship with the desktop graphics panel. */
const unsigned char* port_asset(const char* path, int* size) {
    int slot = !strcmp(path, "Latin.ttf");
    FILE* input = fopen(path, "rb");
    assert(input);
    *size = (int)fread(storage[slot], 1, sizeof storage[slot], input);
    assert(*size && feof(input));
    fclose(input);
    return storage[slot];
}

static void draw(const GraphicsPanel* panel, const char* text, int align) {
    memset(pixels, 0, sizeof pixels);
    panel_text(panel, 211, 35, 17, WHITE, text, align);
}

/** Detect a missing number even when the larger Chinese prefix still renders. */
static void distinct(const GraphicsPanel* p, const char* a, const char* b, int align) {
    draw(p, a, align);
    memcpy(reference, pixels, sizeof pixels);
    draw(p, b, align);
    assert(memcmp(reference, pixels, sizeof pixels));
}

static void bounds(const GraphicsPanel* p, const char* resolution, const char* factor) {
    memset(pixels, 0, sizeof pixels);
    panel_status(p, 35, resolution, factor);
    int end = -1, start = IMAGE_W;
    for (int i = 0; i < IMAGE_W * IMAGE_H; ++i) {
        unsigned r = pixels[i] >> 16 & 255, b = pixels[i] & 255;
        if (r < b)
            end = high(end, i % IMAGE_W);
        else if (r > b)
            start = low(start, i % IMAGE_W);
    }
    assert(end > panel_px(p, 150));
    assert(start < panel_px(p, 335));
    if (start <= end)
        fprintf(stderr, "%s [%d] vs %s [%d] at %g\n", resolution, end, factor, start, p->scale);
    assert(start > end);
}

int main(void) {
    GraphicsPanel p = {.w = IMAGE_W, .h = IMAGE_H};
    p.latin = tenon_screen_font("Latin.ttf");
    p.han = tenon_screen_font("Han.ttf");
    assert(p.latin && p.han);
    for (int i = 6; i <= 40; ++i) {
        p.scale = i * .05f;
        distinct(&p, "纹理坐标 0", "纹理坐标 1", 1);
        distinct(&p, "当前  640x360 > 1280x720", "当前  645x362 > 1280x720", 0);
        distinct(&p, "帧生成  2x / 上限 3x", "帧生成  2x / 上限 4x", 2);
        distinct(&p, "帧生成  2x / 上限 3x", "帧生成  3x / 上限 3x", 2);
        bounds(&p, "当前  2560x1440 > 3840x2160", "帧生成  6x / 上限 6x");
        bounds(&p, "Active  2560x1440 > 3840x2160", "FG  6x / max 6x");
    }
    tenon_screen_release(p.han);
    tenon_screen_release(p.latin);
    puts("Panel font coverage, mixed text and status layout OK");
    return 0;
}
