#ifndef TENON_VK_READBACK_H
#define TENON_VK_READBACK_H
#include "reconstruction.h"
#include <string.h>
#include <stdlib.h>

/** Raw HDR and spatial output share a slot before variance and the optional guide planes.
 * Size the largest tile including its apron. */
static size_t auxiliaries(Frame* frame, int denoise, uint32_t largest) {
    bool measure = frame->scene.options & FILM_VARIANCE;
    if (!frame->pixels && (denoise == 2 || measure))
        return 0;
    if (denoise == 2 && !frame->cpu_filter) {
        frame->cpu_filter = malloc(frame->pixel_count * sizeof(Vec4));
        if (!frame->cpu_filter)
            return 0;
    }
    frame->scene.options &= ~(FILM_SPLIT | FILM_GUIDES | FILM_RR | FILM_DEVICE | FILM_PARTICLE_BIAS);
    Gpu* g = frame->gpu;
    const bool rr = g && (g->d.dlss & NGX_RR);
    if (g && g->guides) {
        g->guides->ready = false;
        VkExtent3D size = g->guides->active;
        /** Direct SR clients may request the output size after tracing. In that case the
         * bridge is recreated at evaluation and can still upload CPU depth and velocity. */
        if ((!rr || !denoise) && (g->d.dlss & (NGX_SR | NGX_RR)) &&
            g->guides->count == (rr ? GUIDE_COUNT : IMAGE_COUNT) &&
            frame->scene.width == size.width && frame->scene.height == size.height)
            frame->scene.options |= FILM_GUIDES | (rr ? FILM_RR : 0);
    }
    if (!frame->pixels) {
        if (!(frame->scene.options & FILM_GUIDES))
            return 0;
        frame->scene.options |= FILM_DEVICE;
    }
    if (rr && !(frame->scene.options & FILM_RR))
        return 0;
    if (denoise && (measure || (frame->scene.options & FILM_GUIDES)))
        frame->scene.options |= FILM_SPLIT;
    bool color = denoise || (frame->scene.options & FILM_GUIDES);
    size_t stride = (color ? sizeof(Vec4) : 0) + (measure ? sizeof(float) : 0);
    if (frame->scene.options & FILM_GUIDES) {
        size_t components = rr ? GUIDE_FLOATS : MOTION_DEPTH_FLOATS;
        if (frame->scene.volume_count && reconstruction_particles(g, g->guides)) {
            frame->scene.options |= FILM_PARTICLE_BIAS;
            components++;
        }
        return align_up(largest * stride, sizeof(Vec4)) + largest * components * sizeof(float);
    }
    return stride ? largest * stride : sizeof(Vec4);
}

static void readback(Gpu* g, Frame* frame, int denoise, size_t pixels, size_t from, size_t dest,
                     uint32_t length) {
    Pixel* row = frame->pixels + dest;
    memcpy(row, (Pixel*)g->pixels.mapped + from, length * sizeof(Pixel));
    bool guides = frame->scene.options & FILM_GUIDES;
    if (frame->scene.options & FILM_VARIANCE) {
        const float* variance = (float*)g->filtered.mapped + (denoise || guides ? 4 * pixels : 0);
        memcpy(frame->variance + dest, variance + from, length * sizeof(float));
    }
    /** Film capture must see raw RGB first, then resolve the filtered colors. */
    const Vec4* filtered = (Vec4*)g->filtered.mapped;
    if (denoise && guides) {
        /** NGX expects opaque alpha. Preserve the original view depth in the host film. */
        for (uint32_t i = 0; i < length; ++i) {
            Vec4 rgba = filtered[from + i];
            rgba.w = row[i].color_depth.w;
            if (denoise == 2)
                frame->cpu_filter[dest + i] = rgba;
            else
                row[i].color_depth = rgba;
        }
    } else if (denoise == 2)
        memcpy(frame->cpu_filter + dest, filtered + from, length * sizeof(Vec4));
    else if (denoise)
        for (uint32_t i = 0; i < length; ++i)
            row[i].color_depth = filtered[from + i];
}
#endif
