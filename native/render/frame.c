#include "../render.h"
#include "../movie.h"
#include "../report.h"
#include "../dlss.h"
#include "scene.h"
#include "preview.h"
#include "film_storage.h"
#include <stdlib.h>
#include <math.h>
#include <string.h>

enum { FRAME_SLOTS = 16 };
static struct {
    int64_t id;
    Frame* frame;
} slots[FRAME_SLOTS];
static int64_t next_id = FRAME_SLOTS;

Frame* rt_frame(int64_t id) {
    if (id <= 0)
        return id == -1 ? cpu_tile_frame() : NULL;
    unsigned slot = (unsigned)(id % FRAME_SLOTS);
    return slots[slot].id == id ? slots[slot].frame : NULL;
}

int64_t rt_frame_create(int32_t backend, int32_t device_index, unsigned dlss) {
    if (device_index < -1 || backend < 0 || backend > 4 || (backend == 0 && device_index >= 0))
        return -1;
    unsigned slot = 0;
    while (slot < FRAME_SLOTS && slots[slot].frame)
        ++slot;
    if (slot == FRAME_SLOTS || next_id > INT64_MAX - FRAME_SLOTS)
        return -1;
    Frame* f = calloc(1, sizeof(*f));
    if (!f)
        return -1;
    if (backend != 0) {
        int status;
        f->compute = backend >= 3;
        f->gpu = preview_acquire(device_index, backend, dlss, &status);
        if (f->gpu)
            gpu_pressure(f->gpu, f);
        if (!f->gpu) {
            free(f);
            return status;
        }
    }
    int64_t id = next_id + slot;
    next_id += FRAME_SLOTS;
    slots[slot].id = id;
    slots[slot].frame = f;
    return id;
}

int64_t tenon_rt_device_info(int64_t id, int32_t field) {
    Frame* f = rt_frame(id);
    if (!f || (unsigned)field > 9)
        return -1;
    if (!f->gpu)
        return 0;
    return field == 0 ? (f->compute ? 3 : 1) : gpu_property(f->gpu, field);
}

int64_t tenon_rt_create(int32_t backend, int32_t device_index) {
    return rt_frame_create(backend, device_index, 0);
}

int64_t tenon_dlss_create(int32_t backend, int32_t device_index) {
    if (!tenon_dlss_compiled() || (backend != 2 && backend != 4))
        return 0;
    return rt_frame_create(backend, device_index, NGX_SR);
}

void tenon_rt_destroy(int64_t id) {
    Frame* f = rt_frame(id);
    if (!f)
        return;
    if (f->movie)
        tenon_movie_close(id, 0, NULL);
    tenon_report_close(id, 0);
    slots[id % FRAME_SLOTS].frame = NULL;
    preview_release(f->gpu);
    cpu_destroy(f->bvh);
    radiance_destroy(f->radiance);
    mesh_destroy(f->mesh);
    for (unsigned i = 0; i < 16; ++i)
        terrain_destroy(f->fields[i]);
    free(f->vertices);
    free(f->nodes);
    free(f->resolved);
    free(f->prior);
    free(f->display);
    page_feedback_bind(&f->feedback, NULL);
    free(f->texels);
    free(f->pixels);
    free(f->history_pixels);
    free(f->cpu_filter);
    free(f->variance);
    cpu_jobs_destroy(f->jobs);
    free(f);
}

int32_t tenon_rt_clear(int64_t id) {
    Frame* f = rt_frame(id);
    if (!f || f->revision == INT64_MAX)
        return 0;
    f->revision++;
    f->detail.terrain = false;
    f->climate.colors = 0;
    for (unsigned i = 0; i < 8; ++i)
        f->detail.stats[i] = 0;
    f->material_count = f->scene.light_count = f->triangles = f->paged_faces = 0;
    f->scene.smoke_count = 0;
    f->scene.dome = (Dome){0};
    f->scene.baked = (BakedLight){0};
    memset(f->used, 0, sizeof(f->used));
    f->masked = f->blended = false;
    page_feedback_bind(&f->feedback, NULL);
    f->atlas_id = 0;
    f->texel_count = f->scene.transmissive = f->scene.volume_count = 0;
    f->dirty = true;
    f->bindings.count = 0;
    f->node_count = 0;
    return 1;
}

int64_t tenon_rt_revision(int64_t id) {
    Frame* f = rt_frame(id);
    return f ? f->revision : -1;
}

int32_t tenon_rt_reset_history(int64_t id) {
    Frame* f = rt_frame(id);
    if (!f)
        return 0;
    f->completed = false;
    return 1;
}

static int32_t begin(int64_t id, int32_t width, int32_t height, int32_t samples, int32_t aa,
                     int32_t bounces, int32_t seed, int32_t denoise, double history, bool device) {
    Frame* f = rt_frame(id);
    if (device && (!f || !f->gpu || !f->dlss_height))
        return 0;
    if (!f || !f->camera_set || !f->triangles || width <= 0 || height <= 0 || width > 8192 ||
        height > 8192 || (int64_t)width * height > 33177600 || samples <= 0 || samples > 4096 ||
        aa < 1 || aa > 4 || samples * aa * aa > 4096 || bounces < 0 || bounces > 12 ||
        !(history >= 0 && history <= 1))
        return 0;
    Scene* s = &f->scene;
    size_t count = (size_t)width * height;
    bool same = f->completed && s->width == (uint32_t)width && s->height == (uint32_t)height;
    f->display_ready = false;
    f->prior_width = same && !f->device_output ? f->resolved_width : 0;
    f->prior_height = same && !f->device_output ? f->resolved_height : 0;
    f->device_output = false;
    s->jitter = (Vec4){0};
    f->resolved_width = f->resolved_height = 0;
    f->resolved_written = 0;
    if (!film_storage(f, count, same && history > 0, device))
        return 0;
    s->options = (f->texel_count != 0) | (f->masked ? 2u : 0u) | (f->blended ? 4u : 0u) |
                 (f->anisotropy << 8);
    s->width = width;
    s->height = height;
    s->samples = samples;
    s->aa = aa;
    s->bounces = bounces;
    s->seed = (uint32_t)seed;
    /** Reuse positions after an uploaded motion step, unless the projection type changed. */
    bool reproject = (same || (f->adaptive_input && f->completed)) &&
                     s->current.origin.w == s->previous.origin.w;
    s->history = reproject ? (f->dirty ? 2 : 1) : 0;
    f->completed = false;
    if (f->gpu)
        return f->compute ? 3 : 2;
    if (denoise && !f->cpu_filter)
        f->cpu_filter = malloc(count * sizeof(Vec4));
    return !denoise || f->cpu_filter != NULL;
}

int32_t tenon_rt_begin(int64_t id, int32_t width, int32_t height, int32_t samples, int32_t aa,
                       int32_t bounces, int32_t seed, int32_t denoise, double history) {
    return begin(id, width, height, samples, aa, bounces, seed, denoise, history, false);
}

int32_t tenon_rt_begin_device(int64_t id, int32_t width, int32_t height, int32_t samples,
                              int32_t aa, int32_t bounces, int32_t seed) {
    return begin(id, width, height, samples, aa, bounces, seed, 0, 0, true);
}

int32_t tenon_rt_dispatch(int64_t id, int32_t denoise) {
    Frame* f = rt_frame(id);
    return f && f->gpu && f->pixel_count && (unsigned)denoise <= 2 &&
           gpu_render(f->gpu, f, denoise);
}
