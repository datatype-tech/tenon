#include "scene.h"
#include "../rays.h"
#ifdef TENON_PRESENT
#include "vulkan/display.h"
#endif
#include <math.h>
#include <float.h>
#include <stdlib.h>
#include <string.h>

/** Configure jitter and optional temporal history before any samples are traced. */
int32_t tenon_rays_jitter(int64_t id, double x, double y, int32_t retain) {
    Frame* f = rt_frame(id);
    if (!f || f->completed || f->resolved_width || !f->pixel_count || f->scene.jitter.w != 0 ||
        !(fabs(x) <= 0.5 && fabs(y) <= 0.5))
        return 0;
    /** NGX samples textures at display resolution with one extra mip level of detail. */
    float samples = retain < 0 && f->dlss_height ? 2.f * f->dlss_height : 1.f;
    f->scene.jitter = (Vec4){x, y, retain < 0 ? -1 : (retain ? 1 : 0), samples};
    if (retain > 0 && f->prior_width) {
        Vec4* old = f->prior;
        size_t count = f->prior_count;
        f->prior = f->resolved;
        f->prior_count = f->resolved_count;
        f->resolved = old;
        f->resolved_count = count;
    }
    return 1;
}

const Vec4* rt_resolved(const Frame* f) {
#ifdef TENON_PRESENT
    if (f->device_output)
        return display_linear(f);
#endif
    return f->resolved;
}

static int32_t target(int64_t id, int32_t width, int32_t height, bool device) {
    Frame* f = rt_frame(id);
    if (!f || f->completed || !f->pixel_count || width <= 0 || height <= 0 || width > 8192 ||
        height > 8192 || (int64_t)width * height > 33177600)
        return 0;
    size_t count = (size_t)width * height;
    if (device) {
        free(f->resolved);
        f->resolved = NULL;
        f->resolved_count = count;
    } else if (!f->resolved || count != f->resolved_count) {
        Vec4* buffer = realloc(f->resolved, count * sizeof(*buffer));
        if (!buffer)
            return 0;
        f->resolved = buffer;
        f->resolved_count = count;
    }
    f->device_output = device;
    f->resolved_width = width;
    f->resolved_height = height;
    f->resolved_written = 0;
    return 1;
}

int32_t tenon_rays_target(int64_t id, int32_t width, int32_t height) {
    return target(id, width, height, false);
}

/** The legacy linear provider remains available if a device cannot create the display pipeline. */
int32_t tenon_rays_device_target(int64_t id, int32_t width, int32_t height, double exposure,
                                 int32_t tone) {
    Frame* f = rt_frame(id);
    if (!f || f->completed || !f->pixel_count || !(exposure >= -30 && exposure <= 30) ||
        (unsigned)tone > 3)
        return 0;
#ifdef TENON_PRESENT
    Reconstruction* r = f->gpu ? f->gpu->guides : NULL;
    if (r && r->images[OUTPUT_HDR].extent.width == (uint32_t)width &&
        r->images[OUTPUT_HDR].extent.height == (uint32_t)height &&
        !getenv("TENON_DLSS_CPU_DISPLAY") && display_pipeline(f->gpu, r)) {
        f->device_exposure = exposure;
        f->device_tone = tone;
        return target(id, width, height, true);
    }
#endif
    return target(id, width, height, false);
}

int32_t tenon_rays_reduce(int64_t id, int32_t ratio) {
    Frame* f = rt_frame(id);
    if (!f || f->completed || ratio < 2 || ratio > 4 || !f->resolved || !f->pixels ||
        !f->resolved_width || !f->resolved_height || f->resolved_written ||
        f->resolved_width * (unsigned)ratio != f->scene.width ||
        f->resolved_height * (unsigned)ratio != f->scene.height)
        return 0;
#ifdef TENON_NATIVE_PREVIEW
    extern int run_reduce(Frame * f, int ratio);
    return run_reduce(f, ratio);
#else
    return 2;
#endif
}

int32_t tenon_rays_output(int64_t id, int32_t index, double r, double g, double b) {
    Frame* f = rt_frame(id);
    if (!f || !f->resolved || !f->resolved_width || (unsigned)index != f->resolved_written ||
        (unsigned)index >= f->resolved_count ||
        !(fabs(r) <= FLT_MAX && fabs(g) <= FLT_MAX && fabs(b) <= FLT_MAX))
        return 0;
    f->resolved[f->resolved_written++] = (Vec4){r, g, b, 1.0f};
    return 1;
}

int32_t tenon_rays_finish(int64_t id, int32_t success) {
    Frame* f = rt_frame(id);
    if (!f || !f->pixel_count)
        return 0;
    f->completed = success != 0 && (f->pixels || f->resolved_width) &&
                   (!f->resolved_width || f->resolved_written == f->resolved_count);
    if (f->completed) {
        f->scene.previous = f->scene.current;
        f->dirty = f->texels_dirty = false;
        f->bindings.count = 0;
    }
    return f->completed;
}
