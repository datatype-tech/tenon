#include "regions.h"
#include <stdlib.h>
#include <string.h>

enum { LIBRARIES = 8 };
static Library libraries[LIBRARIES];
static Library* selected;
static int64_t generation = 1;

static Library* library(int64_t id) {
    Library* p = libraries + ((uint64_t)id % LIBRARIES);
    return id > 0 && p->id == id ? p : NULL;
}

Library* region_current(void) { return selected; }
int32_t tenon_regions_models(int64_t id, int32_t kib) {
    Library* p = library(id);
    if (!p || p->epoch || kib < 0 || kib > 262144)
        return 0;
    p->model_limit = (uint32_t)kib * 1024u;
    return 1;
}

int64_t tenon_regions_open(int32_t kib, int32_t blocks) {
    if (kib < 64 || kib > 524288 || blocks < 1 || blocks > 256 || generation >= INT64_MAX / LIBRARIES)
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
    Library* p = library(id);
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
    free(p->assets);
    *p = (Library){0};
}

int32_t tenon_regions_add(int64_t id, int32_t group, const char* file) {
    Library* p = library(id);
    if (!p || p->epoch || (unsigned)group >= REGION_COUNT || !file || !*file)
        return 0;
    return region_add(p, group, file);
}

static bool reserve(Library* p, RegionFile* f) {
    while (p->used + f->size > p->budget) {
        RegionFile* oldest = NULL;
        for (unsigned i = 0; i < p->count; ++i) {
            RegionFile* item = p->assets + i;
            if (item->data && item->pin != p->epoch && (!oldest || item->touch < oldest->touch))
                oldest = item;
        }
        if (!oldest)
            return false;
        region_drop_models(p, oldest->serial);
        free(oldest->data);
        oldest->data = NULL;
        oldest->loaded = 0;
        p->used -= oldest->size;
        p->evicted++;
    }
    // A reload gets a new identity, even if malloc returns the same address.
    static uint64_t serial = 1;
    f->serial = serial ? serial++ : 0;
    f->data = malloc(f->size);
    if (!f->data)
        return false;
    p->used += f->size;
    return true;
}

static int load(Library* p, Region* g) {
    bool ready = true;
    for (unsigned i = 0; i < g->count; ++i) {
        RegionFile* f = p->assets + g->files[i];
        if (f->pin != p->epoch) {
            ready = false;
            continue;
        }
        f->touch = ++p->clock;
        while (f->loaded < f->size && p->spent < p->rate) {
            if (!f->data && !reserve(p, f))
                return -1;
            unsigned n = f->size - f->loaded;
            if (n > REGION_BLOCK)
                n = REGION_BLOCK;
            ++p->spent;
            int status = region_block(f, n);
            if (status < 0)
                return -1;
            if (!status)
                break;
            f->loaded += n;
            p->read += n;
        }
        if (f->loaded < f->size) {
            ready = false;
            p->pending++;
        }
    }
    return ready ? 1 : 0;
}

int32_t tenon_regions_tick(int64_t id, int32_t current, int32_t predicted) {
    Library* p = library(id);
    if (!p || selected || current < -1 || current >= REGION_COUNT || predicted < -1 ||
        predicted >= REGION_COUNT || (current < 0 && predicted >= 0))
        return -1;
    ++p->epoch;
    p->pending = p->spent = 0;
    if (current < 0)
        return 0;
    Region* g = p->groups + current;
    for (unsigned i = 0; i < g->count; ++i)
        p->assets[g->files[i]].pin = p->epoch;
    int status = load(p, g);
    if (status <= 0 || predicted < 0 || predicted == current)
        return status;
    uint32_t free_bytes = p->budget - g->size;
    g = p->groups + predicted;
    for (unsigned i = 0; i < g->count; ++i) {
        RegionFile* f = p->assets + g->files[i];
        if (f->pin == p->epoch)
            continue;
        if (f->size <= free_bytes) {
            f->pin = p->epoch;
            free_bytes -= f->size;
        } else
            ++p->deferred;
    }
    // An unavailable prediction must not prevent the current region loading.
    return load(p, g) > 0 ? 3 : 1;
}

int32_t tenon_regions_select(int64_t id) {
    selected = library(id);
    return !id || selected;
}

void tenon_regions_stage(int64_t id, int32_t spent, int32_t done, int32_t count, int32_t flags, int64_t us) {
    Library* p = library(id);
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
    Library* p = library(id);
    if (!p)
        return -1;
    if (key >= 16 && key < 25) {
        const int64_t stats[] = {p->reused, p->reused_bytes, p->hits, p->saved, p->model_bytes,
                                 p->model_limit, p->misses, p->removed, p->reused_vertices};
        return stats[key - 16];
    }
    if (key >= 8 && key < 16)
        return p->stage[key - 8];
    const int64_t values[] = {p->used,p->budget,p->read,p->evicted,p->pending,p->deferred,p->spent,p->count};
    return (unsigned)key < sizeof(values) / sizeof(*values) ? values[key] : -1;
}

int64_t tenon_regions_total(int32_t key) {
    if ((unsigned)key >= 25)
        return -1;
    int64_t sum = 0;
    for (int i = 0; i < LIBRARIES; ++i)
        if (libraries[i].id)
            sum += tenon_regions_metric(libraries[i].id, key);
    return sum;
}
