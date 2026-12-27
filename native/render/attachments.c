#include "scene.h"
#include "../rays.h"
#include <math.h>
#include <float.h>
#include <stdlib.h>
#include <string.h>

static double component(const void* record, int index) {
    float v;
    memcpy(&v, (const char*)record + index * sizeof(float), sizeof(float));
    return v;
}

double tenon_rays_mapping(int64_t id, int32_t material, int32_t slot, int32_t field) {
    Frame* f = rt_frame(id);
    if (!f || (unsigned)material >= f->material_count || (unsigned)slot >= MAP_COUNT ||
        (unsigned)field >= 8)
        return NAN;
    return component(&f->scene.mapping[material][slot], field);
}

int64_t tenon_rays_map_info(int64_t id, int32_t material, int32_t slot, int32_t field) {
    Frame* f = rt_frame(id);
    if (!f || (unsigned)material >= f->material_count || (unsigned)slot >= MAP_COUNT ||
        (unsigned)field > 3)
        return -1;
    Texture t = f->scene.materials[material].maps[slot];
    uint32_t fields[] = {t.offset, t.width, t.height, t.flags};
    return fields[field];
}

int64_t tenon_rays_texel(int64_t id, int32_t index) {
    Frame* f = rt_frame(id);
    if (!f || (unsigned)index >= f->texel_count)
        return -1;
    return f->texels[index];
}

double tenon_rays_camera(int64_t id, int32_t previous, int32_t field) {
    Frame* f = rt_frame(id);
    if (!f || (unsigned)field >= 20)
        return NAN;
    return component(previous ? &f->scene.previous : &f->scene.current, field);
}

int32_t tenon_rays_mode(int64_t id) {
    Frame* f = rt_frame(id);
    return f ? (int32_t)f->scene.history : -1;
}

int32_t tenon_rays_pixel(int64_t id, int32_t index, double r, double g, double b, double z,
                         double nx, double ny, double nz, double rough, double ar, double ag,
                         double ab, double distance, double u, double v, double object,
                         double previous) {
    Frame* f = rt_frame(id);
    if (!f || (unsigned)index >= f->pixel_count)
        return 0;
    f->pixels[index] = (Pixel){
        {r, g, b, z}, {nx, ny, nz, rough}, {ar, ag, ab, distance}, {u, v, object, previous}};
    return 1;
}

double tenon_rays_read(int64_t id, int32_t index, int32_t field, int32_t source) {
    Frame* f = rt_frame(id);
    if (source == 3) {
        if (!f || !f->prior_width || f->scene.jitter.z != 1 ||
            f->resolved_width != f->prior_width || f->resolved_height != f->prior_height ||
            (unsigned)index >= f->prior_count || (unsigned)field >= 3)
            return NAN;
        return component(f->prior + index, field);
    }
    if (source == 2 && f && f->resolved_width) {
        if ((unsigned)field >= 3 || (unsigned)index >= f->resolved_written)
            return NAN;
        return component(f->resolved + index, field);
    }
    if (source == 2)
        source = 0;
    if (source != 0 && source != 1)
        return NAN;
    if (!f || (unsigned)index >= f->pixel_count || (unsigned)field >= 16)
        return NAN;
    Pixel* p = source ? f->history_pixels : f->pixels;
    return p ? component(p + index, field) : NAN;
}

int32_t tenon_rays_rgb(int64_t id, int32_t index, int32_t buffer, double r, double g, double b) {
    Frame* f = rt_frame(id);
    if (!f || (unsigned)index >= f->pixel_count || (buffer && !f->cpu_filter))
        return 0;
    Vec4* out = buffer ? f->cpu_filter + index : &f->pixels[index].color_depth;
    *out = (Vec4){r, g, b, f->pixels[index].color_depth.w};
    return 1;
}

// The live lens uses the same scratch image as the denoiser, including
// after readback from Vulkan. A value of 2 selects the portable Bid kernel.
int32_t tenon_rays_lens(int64_t id, double power, double inverse) {
    Frame* f = rt_frame(id);
    if (!f || f->completed || !f->pixels || !f->pixel_count ||
        !(power > 0 && inverse > 0 && isfinite(power * inverse)))
        return 0;
    if (!f->cpu_filter)
        f->cpu_filter = malloc(f->pixel_count * sizeof(*f->cpu_filter));
    if (!f->cpu_filter)
        return 0;
#ifdef TENON_NATIVE_PREVIEW
    extern int run_lens(Frame * frame, double power, double inverse);
    return run_lens(f, power, inverse);
#else
    return 2;
#endif
}

int32_t tenon_rays_resolve(int64_t id) {
    Frame* f = rt_frame(id);
    if (!f || !f->cpu_filter)
        return 0;
    for (size_t i = 0; i < f->pixel_count; ++i)
        f->pixels[i].color_depth = f->cpu_filter[i];
    return 1;
}

int32_t tenon_rays_jitter(int64_t id, double x, double y, int32_t retain) {
    Frame* f = rt_frame(id);
    if (!f || f->completed || f->resolved_width || !f->pixel_count || f->scene.jitter.w != 0 ||
        !(fabs(x) <= 0.5 && fabs(y) <= 0.5))
        return 0;
    f->scene.jitter = (Vec4){x, y, retain < 0 ? -1 : (retain ? 1 : 0), 1};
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

int32_t tenon_rays_target(int64_t id, int32_t width, int32_t height) {
    Frame* f = rt_frame(id);
    if (!f || f->completed || !f->pixel_count || width <= 0 || height <= 0 || width > 8192 ||
        height > 8192 || (int64_t)width * height > 33177600)
        return 0;
    size_t count = (size_t)width * height;
    if (count != f->resolved_count) {
        Vec4* buffer = realloc(f->resolved, count * sizeof(*buffer));
        if (!buffer)
            return 0;
        f->resolved = buffer;
        f->resolved_count = count;
    }
    f->resolved_width = width;
    f->resolved_height = height;
    f->resolved_written = 0;
    return 1;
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
    if (!f || !f->resolved_width || (unsigned)index != f->resolved_written ||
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
    f->completed = success != 0 && (!f->resolved_width || f->resolved_written == f->resolved_count);
    if (f->completed) {
        f->scene.previous = f->scene.current;
        f->dirty = false;
    }
    return f->completed;
}
