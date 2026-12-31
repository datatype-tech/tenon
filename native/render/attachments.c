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

int32_t tenon_rays_material_used(int64_t id, int32_t material) {
    const Frame* f = rt_frame(id);
    return f && (unsigned)material < f->material_count && f->used[material];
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

/** Report the desired page before following its resident ancestor. */
int64_t tenon_rays_page(int64_t id, int32_t level, int32_t page) {
    Frame* f = rt_frame(id);
    if (!f || !f->feedback || (unsigned)level >= f->texel_count ||
        (unsigned)page >= f->texel_count - (unsigned)level - 1)
        return -1;
    uint32_t base = f->texels[level];
    if (base >= TVT_MAX_PAGES || (unsigned)page >= TVT_MAX_PAGES - base)
        return -1;
    page_sample(f->feedback, base + page);
    return f->texels[level + 1 + page];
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

/** Per-pixel Bid kernels can write disjoint pixels concurrently. Mark each changed plane
 * once per dispatch without contending on an atomic store for every subsequent pixel. */
static void set_modified(bool* flag, bool value) {
#if defined(__GNUC__) || defined(__clang__)
    if (__atomic_load_n(flag, __ATOMIC_RELAXED) != value)
        __atomic_store_n(flag, value, __ATOMIC_RELAXED);
#else
    *flag = value;
#endif
}

int32_t tenon_rays_pixel(int64_t id, int32_t index, double r, double g, double b, double z,
                         double nx, double ny, double nz, double rough, double ar, double ag,
                         double ab, double distance, double u, double v, double object,
                         double previous) {
    Frame* f = rt_frame(id);
    if (!f || !f->pixels || (unsigned)index >= f->pixel_count)
        return 0;
    if (f->gpu && (f->scene.options & FILM_GUIDES))
        set_modified(&f->guides_changed, true);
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
        const Vec4* pixels = rt_resolved(f);
        return pixels ? component(pixels + index, field) : NAN;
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
    if (!f || !f->pixels || (unsigned)index >= f->pixel_count || (buffer && !f->cpu_filter))
        return 0;
    if (f->gpu && (f->scene.options & FILM_GUIDES))
        set_modified(buffer ? &f->filter_matches : &f->hdr_changed, !buffer);
    Vec4* out = buffer ? f->cpu_filter + index : &f->pixels[index].color_depth;
    *out = (Vec4){r, g, b, f->pixels[index].color_depth.w};
    return 1;
}

/** The live lens uses the same scratch image as the denoiser, including
 * after readback from Vulkan. A value of 2 selects the portable Bid kernel. */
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
    f->filter_matches = false;
    return run_lens(f, power, inverse);
#else
    return 2;
#endif
}

int32_t tenon_rays_resolve(int64_t id) {
    Frame* f = rt_frame(id);
    if (!f || !f->pixels || !f->cpu_filter)
        return 0;
    f->hdr_changed = !f->filter_matches;
    for (size_t i = 0; i < f->pixel_count; ++i)
        f->pixels[i].color_depth = f->cpu_filter[i];
    return 1;
}
