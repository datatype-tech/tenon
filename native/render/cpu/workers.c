#define _GNU_SOURCE
#include "../scene.h"
#include "../../tiles.h"
#include <math.h>
#include <pthread.h>
#include <sched.h>
#include <stdatomic.h>
#include <stdlib.h>

#ifdef TENON_BID_WORKERS
// Each invocation of the shared Bid kernel has a thread-local library arena.
// Only scene data and disjoint output ranges cross the boundary.
extern int64_t tenon_integrate_cpu(int64_t id);

enum { LIMIT = 64, HEADER = 11, GROUPS = MAX_VOLUMES / VOLUME_GROUP };
typedef struct FilmJobs {
    atomic_uint next;
    atomic_bool failed;
    unsigned threads, chunk, count, expected;
    bool probes, live, ready;
    double data[HEADER + MAX_MATERIALS * 19 + MAX_LIGHTS * 14 + MAX_VOLUMES * 12 + GROUPS * 4];
} Jobs;

static _Thread_local Frame* current;

Frame* cpu_tile_frame(void) {
    return current;
}

static unsigned lanes(int request, unsigned pixels, unsigned samples, unsigned chunk) {
    unsigned count = request;
    if (!count) {
        if ((uint64_t)pixels * samples < 8192)
            return 1;
        cpu_set_t set;
        count = sched_getaffinity(0, sizeof(set), &set) ? 1 : CPU_COUNT(&set);
        if (count > 32)
            count = 32;
    }
    unsigned tasks = (pixels + chunk - 1) / chunk;
    return count < tasks ? count : tasks;
}

int32_t tenon_tiles_begin(int64_t id, int32_t threads, int32_t flags) {
    Frame* f = rt_frame(id);
    if (id <= 0 || !f || f->gpu || f->completed || !f->pixels || !f->bvh ||
        (unsigned)threads > LIMIT || (unsigned)flags > 3)
        return 0;
    if (f->jobs)
        f->jobs->ready = false;
    Scene* s = &f->scene;
    unsigned samples = s->samples * s->aa * s->aa;
    // Keep Bid preview work on whole scanlines. The main thread composes
    // overlapping local volumes once the underlying film is complete.
    const bool live = (flags & 2) != 0;
    if (live && (s->bounces || samples != 1 || !s->width))
        return 0;
    unsigned chunk = live ? s->width : samples >= 128 ? 8 : samples >= 16 ? 32 : 128;
    unsigned count = lanes(threads, f->pixel_count, samples, chunk);
    if (count <= 1)
        return 1;
    if (!f->jobs)
        f->jobs = malloc(sizeof(Jobs));
    if (!f->jobs)
        return 1;
    Jobs* jobs = f->jobs;
    jobs->threads = count;
    jobs->chunk = chunk;
    jobs->probes = (flags & 1) != 0;
    jobs->live = live;
    jobs->count = 0;
    unsigned groups = (s->volume_count + VOLUME_GROUP - 1) / VOLUME_GROUP;
    jobs->expected =
        HEADER + f->material_count * 19 + s->light_count * 14 + s->volume_count * 12 + groups * 4;
    jobs->ready = jobs->expected <= sizeof(jobs->data) / sizeof(double);
    return jobs->ready ? count : 0;
}

int32_t tenon_tiles_push(int64_t id, double value) {
    Frame* f = rt_frame(id);
    Jobs* j = id > 0 && f ? f->jobs : NULL;
    if (!j || !j->ready || j->count >= j->expected || !isfinite(value))
        return 0;
    j->data[j->count++] = value;
    return 1;
}

static void* shade(void* arg) {
    Frame* source = arg;
    Frame* view = malloc(sizeof(*view));
    if (view) {
        *view = *source;
        view->bvh = cpu_tile_bvh(source->bvh);
    }
    if (view && view->bvh) {
        current = view;
        if (!tenon_integrate_cpu(-1))
            atomic_store(&source->jobs->failed, true);
        current = NULL;
        // Borrowed geometry, device, texture and film buffers stay with source.
        free(view->bvh);
    } else {
        atomic_store(&source->jobs->failed, true);
    }
    free(view);
    return NULL;
}

int32_t tenon_tiles_run(int64_t id) {
    Frame* f = rt_frame(id);
    Jobs* j = id > 0 && f ? f->jobs : NULL;
    if (!j || !j->ready || j->count != j->expected || f->completed)
        return 0;
    j->ready = false;
    atomic_init(&j->next, 0);
    atomic_init(&j->failed, false);
    pthread_t handles[LIMIT - 1];
    unsigned started = 0;
    while (started + 1 < j->threads && !pthread_create(handles + started, NULL, shade, f))
        ++started;
    shade(f);
    for (unsigned i = 0; i < started; ++i)
        pthread_join(handles[i], NULL);
    if (atomic_load(&j->failed) || atomic_load(&j->next) < f->pixel_count)
        return 0;
    return started + 1;
}

int64_t tenon_tiles_info(int64_t id, int32_t field) {
    if (id != -1 || !current)
        return -1;
    const Frame* f = current;
    const Scene* s = &f->scene;
    const uint32_t meta[] = {s->width,
                             s->height,
                             s->samples * s->aa * s->aa,
                             s->aa,
                             f->anisotropy,
                             s->bounces,
                             s->seed,
                             f->jobs->probes,
                             !!(s->options & 16u),
                             !!(s->options & 32u),
                             !!(s->options & FILM_VARIANCE),
                             f->material_count,
                             s->light_count,
                             s->volume_count,
                             f->jobs->chunk,
                             f->jobs->count,
                             f->jobs->live};
    if ((unsigned)field >= sizeof(meta) / sizeof(*meta))
        return -1;
    return meta[field];
}

double tenon_tiles_read(int64_t id, int32_t index) {
    if (id != -1 || !current || (unsigned)index >= current->jobs->count)
        return NAN;
    return current->jobs->data[index];
}

int32_t tenon_tiles_next(int64_t id) {
    if (id != -1 || !current || atomic_load(&current->jobs->failed))
        return -1;
    Jobs* j = current->jobs;
    return atomic_fetch_add_explicit(&j->next, j->chunk, memory_order_relaxed);
}
#else
// A single-file Bid installation can still build the serial renderer.
Frame* cpu_tile_frame(void) {
    return NULL;
}
int32_t tenon_tiles_begin(int64_t id, int32_t threads, int32_t flags) {
    return rt_frame(id) && (unsigned)threads <= 64 && (unsigned)flags <= 3;
}
int32_t tenon_tiles_push(int64_t id, double value) {
    return 0;
}
int32_t tenon_tiles_run(int64_t id) {
    return 0;
}
int64_t tenon_tiles_info(int64_t id, int32_t field) {
    return -1;
}
double tenon_tiles_read(int64_t id, int32_t index) {
    return NAN;
}
int32_t tenon_tiles_next(int64_t id) {
    return -1;
}
#endif
