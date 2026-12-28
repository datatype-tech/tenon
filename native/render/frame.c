#include "../render.h"
#include "../movie.h"
#include "../report.h"
#include "../dlss.h"
#include "scene.h"
#include <stdlib.h>
#include <math.h>

enum { FRAME_SLOTS = 16 };
static struct {
    int64_t id;
    Frame* frame;
} slots[FRAME_SLOTS];
static int64_t next_id = FRAME_SLOTS;

Frame* rt_frame(int64_t id) {
    if (id <= 0)
        return NULL;
    unsigned slot = (unsigned)(id % FRAME_SLOTS);
    return slots[slot].id == id ? slots[slot].frame : NULL;
}

static int64_t create(int32_t backend, int32_t device_index, bool dlss) {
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
        f->gpu = gpu_create(device_index, backend == 2 || backend == 4, f->compute, dlss, &status);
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
    return create(backend, device_index, false);
}

int64_t tenon_dlss_create(int32_t backend, int32_t device_index) {
    if (!tenon_dlss_compiled() || (backend != 2 && backend != 4))
        return 0;
    return create(backend, device_index, true);
}

void tenon_rt_destroy(int64_t id) {
    Frame* f = rt_frame(id);
    if (!f)
        return;
    if (f->movie)
        tenon_movie_close(id, 0, NULL);
    tenon_report_close(id, 0);
    slots[id % FRAME_SLOTS].frame = NULL;
    gpu_destroy(f->gpu);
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
    free(f->texels);
    free(f->pixels);
    free(f->history_pixels);
    free(f->cpu_filter);
    free(f);
}

int32_t tenon_rt_clear(int64_t id) {
    Frame* f = rt_frame(id);
    if (!f || f->revision == INT64_MAX)
        return 0;
    f->revision++;
    f->detail.terrain = false;
    f->climate.colors = 0;
    for (unsigned i = 0; i < 8; ++i) f->detail.stats[i] = 0;
    f->material_count = f->scene.light_count = f->triangles = f->paged_faces = 0;
    f->scene.smoke_count = 0;
    f->scene.dome = (Dome){0};
    f->scene.baked = (BakedLight){0};
    f->masked = f->blended = false;
    f->atlas_id = 0;
    f->texel_count = f->scene.transmissive = f->scene.volume_count = 0;
    f->dirty = true;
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

int32_t tenon_rt_begin(int64_t id, int32_t width, int32_t height, int32_t samples, int32_t aa,
                       int32_t bounces, int32_t seed, int32_t denoise, double history) {
    Frame* f = rt_frame(id);
    if (!f || !f->camera_set || !f->triangles || width <= 0 || height <= 0 || width > 8192 ||
        height > 8192 || (int64_t)width * height > 33177600 || samples <= 0 || samples > 4096 ||
        aa < 1 || aa > 4 || samples * aa * aa > 4096 || bounces < 0 || bounces > 12 ||
        !(history >= 0 && history <= 1))
        return 0;
    Scene* s = &f->scene;
    size_t count = (size_t)width * height;
    bool same = f->completed && s->width == (uint32_t)width && s->height == (uint32_t)height;
    f->display_ready = false;
    f->prior_width = same ? f->resolved_width : 0;
    f->prior_height = same ? f->resolved_height : 0;
    s->jitter = (Vec4){0};
    f->resolved_width = f->resolved_height = 0;
    f->resolved_written = 0;
    if (count != f->pixel_count) {
        Pixel* next = malloc(count * sizeof(Pixel));
        if (!next)
            return 0;
        free(f->pixels);
        free(f->display);
        f->display = NULL;
        free(f->history_pixels);
        free(f->cpu_filter);
        f->history_pixels = NULL;
        f->cpu_filter = NULL;
        f->pixels = next;
        f->pixel_count = count;
    } else if (same && history > 0) {
        Pixel* next = f->history_pixels;
        if (!next)
            next = malloc(count * sizeof(Pixel));
        if (!next)
            return 0;
        f->history_pixels = f->pixels;
        f->pixels = next;
    }
    s->options = (f->texel_count != 0) | (f->masked ? 2u : 0u) | (f->blended ? 4u : 0u) |
                 (f->anisotropy << 8);
    s->width = width;
    s->height = height;
    s->samples = samples;
    s->aa = aa;
    s->bounces = bounces;
    s->seed = (uint32_t)seed;
    // Reuse current positions once an uploaded motion step has been consumed.
    s->history = same ? (f->dirty ? 2 : 1) : 0;
    f->completed = false;
    if (f->gpu)
        return f->compute ? 3 : 2;
    if (denoise && !f->cpu_filter)
        f->cpu_filter = malloc(count * sizeof(Vec4));
    return !denoise || f->cpu_filter != NULL;
}

int32_t tenon_rt_dispatch(int64_t id, int32_t denoise) {
    Frame* f = rt_frame(id);
    return f && f->gpu && f->pixel_count && gpu_render(f->gpu, f, denoise != 0);
}

int32_t tenon_rt_save(int64_t id, const char* path, int32_t channel, double exposure,
                      int32_t tone) {
    Frame* f = rt_frame(id);
    if (!f || !f->completed || !path || !path[0] || channel < 0 || channel > 7 ||
        !(exposure >= -30 && exposure <= 30) || tone < 0 || tone > 3)
        return 0;
    return image_write(f, path, channel, exposure, tone);
}
