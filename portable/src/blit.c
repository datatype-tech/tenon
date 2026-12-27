#include "draw.h"
#include "reconstruct.h"
#include "workers.h"

#ifndef __wasm__
static void scale_row(void* data, int y) {
    Surface* src = data;
    int w = src->width, h = src->height;
    float v = clampf((y + .5f) * h / screen.height - .5f, 0, h - 1);
    int j = (int)v;
    const uint32_t* a = src->pixels + j * w;
    const uint32_t* b = src->pixels + low(j + 1, h - 1) * w;
    for (int x = 0; x < screen.width; x++) {
        float u = clampf((x + .5f) * w / screen.width - .5f, 0, w - 1);
        int i = (int)u, k = low(i + 1, w - 1);
        V3 p = mix(rgb(a[i]), rgb(a[k]), u - i), q = mix(rgb(b[i]), rgb(b[k]), u - i);
        screen.pixels[y * screen.width + x] = color(add(mix(p, q, v - j), vec(.5f, .5f, .5f)));
    }
}

bool port_blit(Surface src) {
    port_parallel(screen.height, scale_row, &src);
    return true;
}
#endif
