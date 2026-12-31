#include "regions.h"
#include <stdlib.h>
#include <string.h>

enum { LIBRARIES = 8 };
static Library libraries[LIBRARIES];
static Library* selected;
static int64_t generation = 1;

Library* region_library(int64_t id) {
    Library* p = libraries + ((uint64_t)id % LIBRARIES);
    return id > 0 && p->id == id ? p : NULL;
}

Library* region_current(void) {
    return selected;
}
int32_t tenon_regions_models(int64_t id, int32_t kib) {
    Library* p = region_library(id);
    if (!p || p->epoch || kib < 0 || kib > 262144)
        return 0;
    p->model_limit = (uint32_t)kib * 1024u;
    return 1;
}

int64_t tenon_regions_open(int32_t kib, int32_t blocks) {
    if (kib < 64 || kib > 524288 || blocks < 1 || blocks > 256 ||
        generation >= INT64_MAX / LIBRARIES)
        return 0;
    for (int i = 0; i < LIBRARIES; ++i) {
        Library* p = libraries + i;
        if (!p->id) {
            p->id = generation++ * LIBRARIES + i;
            p->budget = kib * 1024u;
            p->rate = blocks;
            return p->id;
        }
    }
    return 0;
}

void tenon_regions_close(int64_t id) {
    Library* p = region_library(id);
    if (!p)
        return;
    region_drop_models(p, 0);
    if (selected == p)
        selected = NULL;
    for (unsigned i = 0; i < p->count; ++i) {
        free(p->assets[i].path);
        free(p->assets[i].data);
    }
    for (int i = 0; i < REGION_COUNT; ++i)
        free(p->groups[i].files);
    free(p->index);
    free(p->assets);
    *p = (Library){0};
}

int32_t tenon_regions_add(int64_t id, int32_t group, const char* file) {
    Library* p = region_library(id);
    if (!p || p->epoch || (unsigned)group >= REGION_COUNT || !file || !*file)
        return 0;
    return region_add(p, group, file);
}

int32_t tenon_regions_select(int64_t id) {
    selected = region_library(id);
    return !id || selected;
}

void tenon_regions_stage(int64_t id, int32_t spent, int32_t done, int32_t count, int32_t flags,
                         int64_t us) {
    Library* p = region_library(id);
    if (!p)
        return;
    p->stage[0] = spent;
    p->stage[1] = done;
    p->stage[2] = count;
    p->stage[3] = !!(flags & 1);
    p->stage[4] += !!(flags & 2);
    p->stage[5] += !!(flags & 4);
    p->stage[6] += !!(flags & 8);
    p->stage[7] = us;
}

int64_t tenon_regions_metric(int64_t id, int32_t key) {
    Library* p = region_library(id);
    if (!p)
        return -1;
    if (key >= 25 && key < 29)
        return p->stream[key - 25];
    if (key >= 16 && key < 25) {
        const int64_t stats[] = {p->reused, p->reused_bytes, p->hits,
                                 p->saved,  p->model_bytes,  p->model_limit,
                                 p->misses, p->removed,      p->reused_vertices};
        return stats[key - 16];
    }
    if (key >= 8 && key < 16)
        return p->stage[key - 8];
    const int64_t values[] = {p->used,    p->budget,   p->read,  p->evicted,
                              p->pending, p->deferred, p->spent, p->count};
    return (unsigned)key < sizeof(values) / sizeof(*values) ? values[key] : -1;
}

int64_t tenon_regions_total(int32_t key) {
    if ((unsigned)key >= 29)
        return -1;
    int64_t sum = 0;
    for (int i = 0; i < LIBRARIES; ++i)
        if (libraries[i].id)
            sum += tenon_regions_metric(libraries[i].id, key);
    return sum;
}
