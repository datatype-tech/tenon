#ifndef TENON_TRACE_SAMPLING_H
#define TENON_TRACE_SAMPLING_H
#include "player.h"

// One camera sample per tile per pass. Both ends use integer partitioning,
// including the partial tiles at non-integral render scales. The initial pass
// covers the whole film. Each later pass fills a different exact pixel.
typedef struct {
    int width, height, columns, rows, passes;
} TraceGrid;

static inline TraceGrid trace_grid(void) {
    int desired = tenon_port_option(RAY_WIDTH);
    int columns = desired > 0 ? low(desired, screen.width) : screen.width;
    // Limit automatic reconstruction memory. Explicit native sampling up to
    // 3840 x 2160 still fits a 128 MiB WebGPU storage binding.
    int w = low(screen.width, high(columns, low(2560, columns * 4)));
    int h = high(1, (screen.height * w + screen.width / 2) / screen.width);
    int rows = (h * columns + w - 1) / w;
    int passes = ((w + columns - 1) / columns) * ((h + rows - 1) / rows);
    return (TraceGrid){w, h, columns, rows, passes};
}

static inline int trace_slot(int w, int h, int pass) {
    static const int four[16] = {5, 15, 3, 12, 0, 10, 6, 9, 2, 8, 7, 13, 1, 11, 4, 14};
    static const int three[9] = {4, 0, 8, 2, 6, 3, 5, 1, 7};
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
    int center = (h - 1) / 2 * w + (w - 1) / 2;
    return (center + n - pass % n) % n;
}
#endif
