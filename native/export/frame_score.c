#include "../report.h"
#include "frame_window.h"
#include <math.h>
#include <stdlib.h>

uint8_t* tenon_capture_decode(const uint8_t* data, int bytes, int width, int height);

typedef struct {
    uint64_t sum, squared, changed, delta;
    unsigned peak;
    double quality;
} Totals;

/** Keep integer-scaled Rec.709 luma until the final division, like the editor.
 * All sums for one window, including second moments, fit in 53 bits.
 */
static double ssim(const Window* w, double count) {
    double a = w->x / count, b = w->y / count;
    double c1 = 25500.0 * 25500.0, c2 = 76500.0 * 76500.0;
    double light = (2 * a * b + c1) / (a * a + b * b + c1);
    double vx = fmax(0, w->xx / count - a * a), vy = fmax(0, w->yy / count - b * b);
    double structure = (2 * (w->xy / count - a * b) + c2) / (vx + vy + c2);
    return fmax(-1, fmin(1, light * structure));
}

static inline double luma(const uint8_t* p) {
    return 2126 * p[0] + 7152 * p[1] + 722 * p[2];
}

static inline void accumulate(const uint8_t* a, const uint8_t* b, int16_t* previous, Window* w) {
    double x = luma(a), y = luma(b);
    w->x += x;
    w->y += y;
    w->xx += x * x;
    w->yy += y * y;
    w->xy += x * y;
    unsigned changed = 0;
    for (int k = 0; k < 3; ++k) {
        int residual = a[k] - b[k];
        unsigned d = (unsigned)abs(residual);
        w->distance += d;
        w->squared += d * d;
        changed |= d;
        if (d > w->peak)
            w->peak = d;
        w->delta += (unsigned)abs(residual - previous[k]);
        previous[k] = (int16_t)residual;
    }
    w->changed += changed != 0;
}

/** Score one pair in a single pass. Process partial windows at their true size.
 * Ties keep the first block in row-major order, including for identical images.
 */
static void measure(const uint8_t* a, const uint8_t* b, int width, const int32_t* region,
                    int16_t* history, TenonFrameScore* result) {
    const int x = region[0], y = region[1], w = region[2], h = region[3];
    Totals t = {0};
    result->block_mae = -1;
    for (int v = 0; v < h; v += SIDE) {
        const int bottom = v + SIDE < h ? v + SIDE : h;
        for (int u = 0; u < w; u += SIDE) {
            const int right = u + SIDE < w ? u + SIDE : w;
            Window local = {0};
#ifdef TENON_FRAME_SSE2
            if (right - u == SIDE && bottom - v == SIDE) {
                int start = ((v + y) * width + x + u) * 4;
                complete_block(a + start, b + start, width * 4, history + (v * w + u) * 3, w * 3,
                               &local);
            } else
#endif
                for (int row = v; row < bottom; ++row) {
                    int j = ((row + y) * width + x + u) * 4;
                    int k = (row * w + u) * 3;
                    for (int col = u; col < right; ++col, j += 4, k += 3)
                        accumulate(a + j, b + j, history + k, &local);
                }
            double n = (right - u) * (bottom - v);
            double mae = local.distance / (n * 3), score = ssim(&local, n);
            t.sum += local.distance;
            t.squared += local.squared;
            t.changed += local.changed;
            t.delta += local.delta;
            if (t.peak < local.peak)
                t.peak = local.peak;
            t.quality += n * score;
            if (mae > result->block_mae) {
                result->x = x + u;
                result->y = y + v;
                result->block_mae = mae;
                result->block_ssim = score;
            }
        }
    }
    double pixels = w * h;
    result->mae = (double)t.sum / (pixels * 3);
    result->mse = (double)t.squared / (pixels * 3);
    result->temporal = (double)t.delta / (pixels * 3);
    result->changed = (double)t.changed / pixels;
    result->ssim = t.quality / pixels;
    result->peak = (int32_t)t.peak;
}

int32_t tenon_score_png(const uint8_t* current, int32_t n, const uint8_t* reference, int32_t m,
                        int32_t width, int32_t height, const int32_t* region, int16_t* history,
                        int32_t samples, TenonFrameScore* result) {
    if (!current || !reference || !region || !history || !result || n < 33 || m < 33 || width < 1 ||
        width > 1920 || height < 1 || height > 1080)
        return 0;
    const int x = region[0], y = region[1], w = region[2], h = region[3];
    if (x < 0 || y < 0 || w < 1 || h < 1 || w > width || h > height || x > width - w ||
        y > height - h || samples != 3 * w * h)
        return 0;
    uint8_t* a = tenon_capture_decode(current, n, width, height);
    if (!a)
        return 0;
    uint8_t* b = tenon_capture_decode(reference, m, width, height);
    if (!b) {
        free(a);
        return 0;
    }
    measure(a, b, width, region, history, result);
    free(a);
    free(b);
    return 1;
}
