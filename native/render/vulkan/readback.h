#ifndef TENON_VK_READBACK_H
#define TENON_VK_READBACK_H
#include "gpu.h"
#include <string.h>
#include <stdlib.h>

// The optional variance plane is at the end of each tile, immediately after
// any spatial output. Allocate for the largest tile including its apron.
static size_t auxiliaries(Frame* frame, int denoise, uint32_t largest) {
    bool measure = frame->scene.options & FILM_VARIANCE;
    if (denoise == 2 && !frame->cpu_filter) {
        frame->cpu_filter = malloc(frame->pixel_count * sizeof(Vec4));
        if (!frame->cpu_filter)
            return 0;
    }
    frame->scene.options &= ~FILM_SPLIT;
    if (measure && denoise)
        frame->scene.options |= FILM_SPLIT;
    size_t stride = (denoise ? sizeof(Vec4) : 0) + (measure ? sizeof(float) : 0);
    return stride ? largest * stride : sizeof(Vec4);
}

static void readback(Gpu* g, Frame* frame, int denoise, size_t pixels, size_t from, size_t dest,
                     uint32_t length) {
    Pixel* row = frame->pixels + dest;
    memcpy(row, (Pixel*)g->pixels.mapped + from, length * sizeof(Pixel));
    if (frame->scene.options & FILM_VARIANCE) {
        const float* variance = (float*)g->filtered.mapped + (denoise ? 4 * pixels : 0);
        memcpy(frame->variance + dest, variance + from, length * sizeof(float));
    }
    // Film capture must see raw RGB first, then resolve the filtered colors.
    const Vec4* filtered = (Vec4*)g->filtered.mapped;
    if (denoise == 2)
        memcpy(frame->cpu_filter + dest, filtered + from, length * sizeof(Vec4));
    else if (denoise)
        for (uint32_t i = 0; i < length; ++i)
            row[i].color_depth = filtered[from + i];
}
#endif
