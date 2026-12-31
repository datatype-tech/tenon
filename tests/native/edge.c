#include "reconstruct.h"
#include "workers.h"
#include "render/looks.h"
#include <stdio.h>

Surface screen;
int32_t tenon_port_option(int32_t slot) {
    return slot == ANTIALIAS ? 1 : 0;
}
void port_parallel(int count, PortWork fn, void* data) {
    for (int i = 0; i < count; i++)
        fn(data, i);
}

static uint32_t seed = 76831;
static uint32_t noise(void) {
    seed = seed * 1664525 + 1013904223;
    return seed;
}

int main(void) {
    enum { W = 257, H = 131 };
    static uint32_t input[W * H], output[W * H], actual[W * H];
    for (int set = 0; set < 32; set++) {
        int w = set == 0 ? 1 : W, h = set == 1 ? 1 : H;
        for (int i = 0; i < w * h; i++) {
            /** Include hard edges, gradients, constant regions and values
             * very close to both branches of the FXAA contrast threshold. */
            uint32_t level = (uint32_t)(i % w + (int)(noise() % (set + 1))) & 255;
            input[i] = (set % 5 == 0 ? noise() : (level * 0x010101u) ^ (noise() & 0x030303u)) |
                       0xff000000u;
        }
        DisplayPass p = {(uint8_t*)input, (uint8_t*)output, w, h, 4, true, 0, 0};
        for (int y = 0; y < h; y++)
            display_row(&p, y);
        memcpy(actual, input, sizeof(input));
        screen = (Surface){.width = w, .height = h, .pixels = actual};
        if (!port_filter(false) || memcmp(output, actual, w * h * sizeof(*actual))) {
            fprintf(stderr, "Packed FXAA mismatch in set %d\n", set);
            return 1;
        }
    }
    filter_release();
    return 0;
}
