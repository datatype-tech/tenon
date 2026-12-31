#include "reconstruct.h"
#include "render/looks.h"
#include "workers.h"

static uint8_t* copy;
static size_t capacity;

void filter_release(void) {
    free(copy);
    copy = NULL;
    capacity = 0;
}

/** Cheap, conservative contrast test for unwarped BGRA. The Rec.709
 * coefficients are exact integers with denominator 10000. Keep a small
 * guard at each threshold for the float implementation in display_edge. */
static inline int luma(const uint8_t* row, int x) {
    const uint8_t* p = row + x * 4;
    return 2126 * p[2] + 7152 * p[1] + 722 * p[0];
}

static void aa_row(void* data, int y) {
    const DisplayPass* p = data;
    const uint8_t* row = p->src + 4 * p->w * y;
    const uint8_t* above = y ? row - 4 * p->w : row;
    const uint8_t* below = y + 1 < p->h ? row + 4 * p->w : row;
    uint8_t* dest = p->dst + 4 * p->w * y;
    int last = luma(row, 0), now = last;
    for (int x = 0; x < p->w; x++, dest += 4) {
        int next = x + 1 < p->w ? luma(row, x + 1) : now;
        int top = luma(above, x), bottom = luma(below, x);
        int hi = high(now, high(high(last, next), high(top, bottom)));
        int lo = low(now, low(low(last, next), low(top, bottom)));
        last = now;
        now = next;
        dest[3] = 255;
        if (hi - lo + 4 < high(89250, hi / 8))
            continue;
        DisplayColor c = display_edge(p, x, y, display_read(p, x, y));
        dest[2] = (uint8_t)(display_sat(c.r) * 255 + .5f);
        dest[1] = (uint8_t)(display_sat(c.g) * 255 + .5f);
        dest[0] = (uint8_t)(display_sat(c.b) * 255 + .5f);
    }
}

bool port_filter(bool stabilize) {
    int style = tenon_port_option(FILTER);
    float gain = tenon_port_option(FILTER_GAIN) * .01f;
    /** A central motion sample has no subpixel coverage. Soften only
     * detected edges, after capturing raw history. Keep sparse grids cheap. */
    bool fxaa = tenon_port_option(ANTIALIAS) == 1 || stabilize;
    if (!fxaa && (!style || gain <= 0))
        return true;
    size_t n = (size_t)screen.width * screen.height * 4;
    if (n > capacity) {
        uint8_t* fresh = realloc(copy, n);
        if (!fresh)
            return false;
        copy = fresh;
        capacity = n;
    }
    memcpy(copy, screen.pixels, n);
    DisplayPass p = {copy, (uint8_t*)screen.pixels, screen.width, screen.height, 4, fxaa, style,
                     gain};
    port_parallel(p.h, fxaa && (!style || gain <= 0) ? aa_row : display_row, &p);
    return true;
}
