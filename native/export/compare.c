#include "../report.h"
#include <stdlib.h>
#include <string.h>

/** Decoding shares the project's private stb_image implementation. */
uint8_t* tenon_capture_decode(const uint8_t* data, int bytes, int width, int height);

int32_t tenon_compare_png(const uint8_t* before, int32_t n, const uint8_t* after, int32_t m,
                          int32_t w, int32_t h, int32_t tolerance, uint32_t* summary, uint8_t* map,
                          uint8_t* samples) {
    if (!before || !after || !summary || !map || n < 33 || m < 33 || w < 1 || h < 1 || w > 8192 ||
        h > 8192 || w * h > 16777216 || (unsigned)tolerance > 255)
        return 0;
    uint8_t* a = tenon_capture_decode(before, n, w, h);
    uint8_t* b = a ? tenon_capture_decode(after, m, w, h) : NULL;
    if (!a || !b) {
        free(a);
        return 0;
    }
    memset(summary, 0, 261 * sizeof(uint32_t));
    uint32_t* box = summary + 256;
    box[0] = w;
    box[1] = h;
    int maximum = -1;
    for (int y = 0; y < h; ++y) {
        /** Filter type 0 before each row of the indexed diagnostic PNG. */
        *map++ = 0;
        for (int x = 0; x < w; ++x) {
            int i = y * w + x, k = i * 4, delta = 0;
            for (int c = 0; c < 4; ++c) {
                int d = abs(a[k + c] - b[k + c]);
                if (d > delta)
                    delta = d;
            }
            if (samples) {
                memcpy(samples + 8 * i, a + k, 4);
                memcpy(samples + 8 * i + 4, b + k, 4);
            }
            ++summary[delta];
            *map++ = (uint8_t)delta;
            if (delta > maximum) {
                maximum = delta;
                summary[260] = i;
            }
            if (delta <= tolerance)
                continue;
            if ((unsigned)x < box[0])
                box[0] = x;
            if ((unsigned)y < box[1])
                box[1] = y;
            if ((unsigned)x >= box[2])
                box[2] = x + 1;
            if ((unsigned)y >= box[3])
                box[3] = y + 1;
        }
    }
    free(a);
    free(b);
    return 1;
}
