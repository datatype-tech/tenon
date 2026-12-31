#ifndef TENON_TRACE_SAMPLING_H
#define TENON_TRACE_SAMPLING_H
#include "player.h"
#include "temporal.h"

/** One camera sample per tile per pass. Both ends use integer partitioning,
 * including the partial tiles at non-integral render scales. The initial pass
 * covers the whole film. Each later pass fills a different exact pixel. */
typedef struct {
    int width, height, columns, rows, passes;
} TraceGrid;

static inline TraceGrid trace_grid(void) {
    int desired = tenon_port_option(RAY_WIDTH);
    int columns = desired > 0 ? low(desired, screen.width) : screen.width;
    /** Limit automatic reconstruction memory. Explicit native sampling up to
     * 3840 x 2160 still fits a 128 MiB WebGPU storage binding. */
    int w = low(screen.width, high(columns, low(2560, columns * 4)));
    int h = high(1, (screen.height * w + screen.width / 2) / screen.width);
    int rows = (h * columns + w - 1) / w;
    int passes = ((w + columns - 1) / columns) * ((h + rows - 1) / rows);
    return (TraceGrid){w, h, columns, rows, passes};
}

static inline int trace_slot(int w, int h, int pass) {
    /** Build nested checkerboards. Rectangular boundary tiles use the
     * same corner in pass two, avoiding clumps at 3-to-4 pixel seams. */
    static const int wide[12] = {5, 11, 3, 8, 2, 9, 0, 10, 7, 4, 1, 6};
    static const int short_side[6] = {1, 5, 3, 2, 4, 0};
    static const int four[16] = {5, 15, 7, 13, 0, 10, 2, 8, 6, 12, 3, 9, 1, 11, 4, 14};
    static const int three[9] = {4, 8, 2, 6, 0, 5, 3, 7, 1};
    if (w == h) {
        if (w == 4)
            return four[pass % 16];
        if (w == 3)
            return three[pass % 9];
        if (w == 2)
            return (pass * 3) % 4;
        return 0;
    }
    int n = w * h;
    if (n == 12 || n == 6) {
        int id = n == 12 ? wide[pass % 12] : short_side[pass % 6];
        return w > h ? id : (id % h) * w + id / h;
    }
    int center = (h - 1) / 2 * w + (w - 1) / 2;
    return (center + n - pass % n) % n;
}

/** Keep motion samples on a separable lattice, including at fractional
 * scales. Coordinates are fractions in eighths of the current tile. */
typedef struct {
    int x, y;
} TraceOffset;
static inline TraceOffset trace_shift(int age) {
    static const TraceOffset shifts[8] = {{3, 3}, {7, 7}, {1, 5}, {5, 1},
                                          {2, 0}, {6, 4}, {0, 6}, {4, 2}};
    return shifts[previous_view.fixed ? 0 : age & 7];
}
static inline int moving_slot(int w, int h, int age) {
    TraceOffset s = trace_shift(age);
    return (s.y * h / 8) * w + s.x * w / 8;
}

/** Bits denote samples actually traced, independent of how missing pixels
 * were reconstructed. Four columns and rows is the largest possible tile. */
static inline unsigned trace_mask(int w, int h, int pass, int age) {
    if (age)
        return 1u << moving_slot(w, h, age);
    unsigned mask = 0;
    for (int i = 0; i < w * h && i <= pass; i++)
        mask |= 1u << trace_slot(w, h, i);
    return mask;
}
/** In the first TAA sweep, neighboring output pixels often interpolate
 * the same visibility sample. Gather across the actual spacing of useful
 * rays until enough distinct hits exist for a compact neighborhood. */
typedef struct {
    int step, neighbors;
    float center;
} ShadowKernel;

static inline ShadowKernel shadow_kernel(TraceGrid grid, int phase, int aa) {
    int extent = grid.width / grid.columns;
    int step = phase ? 1 : extent;
    if (aa != 2 || phase + 1 >= 2 * grid.passes)
        return (ShadowKernel){step, 8, 2.f};
    const int samples = phase + 1;
    if (samples * 8 <= grid.passes)
        step = extent;
    else if (samples * 2 <= grid.passes)
        step = low(2, extent);
    return (ShadowKernel){step, step == 1 ? 12 : 8, 1.125f};
}
void trace_shadows(const uint32_t* source, const uint32_t* guide, ShadowKernel kernel);

void trace_estimate(TraceGrid grid, int pass, int age, uint32_t* pixels, const float* depth,
                    uint32_t* guide);
#endif
