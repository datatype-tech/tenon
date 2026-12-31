/** Off-thread editor preview. Reuse the renderer's display pass without
 * exposing a file system, memory allocator, or game bindings to the worker. */
#include "../../native/render/looks.h"

enum { MAX_PIXELS = 1920 * 1080 };
static uint8_t pixels[MAX_PIXELS * 4], output[MAX_PIXELS * 4];

uint8_t* photo_input(void) {
    return pixels;
}

static void swap_rb(uint8_t* image, int n) {
    for (int i = 0; i < n; ++i, image += 4) {
        const uint8_t red = image[0];
        image[0] = image[2];
        image[2] = red;
    }
}

/** Source pixels are RGBA8. One upload can serve many sliders and thumbnails. */
int photo_prepare(int w, int h) {
    if (w < 1 || h < 1 || w > MAX_PIXELS / h)
        return 0;
    swap_rb(pixels, w * h);
    return 1;
}

uint8_t* photo_preview(int w, int h, int fxaa, int style, int strength) {
    if (w < 1 || h < 1 || w > MAX_PIXELS / h || style < 0 || style > 7 || strength < 0 ||
        strength > 100)
        return 0;
    DisplayPass pass = {pixels, output, w, h, 4, fxaa != 0, style, strength / 100.f};
    for (int row = 0; row < h; ++row)
        display_row(&pass, row);
    swap_rb(output, w * h);
    return output;
}
