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
    char* path = region_path(file);
    if (!path)
        return 0;
    unsigned index = 0;
    while (index < p->count && strcmp(p->assets[index].path, path))
        ++index;
    if (index == p->count) {
        RegionFile f = {.path = path};
        if (index == REGION_FILES || !region_info(&f)) {
            free(path);
            return 0;
        }
        RegionFile* assets = realloc(p->assets, (index + 1) * sizeof(RegionFile));
        if (!assets) {
            free(path);
            return 0;
        }
        p->assets = assets;
        p->assets[p->count++] = f;
    } else
        free(path);
    Region* region = p->groups + group;
    for (unsigned i = 0; i < region->count; ++i)
        if ((unsigned)region->files[i] == index)
            return 1;
    if (region->size + p->assets[index].size > p->budget)
        return -1;
    int* files = realloc(region->files, (region->count + 1) * sizeof(int));
    if (!files)
        return 0;
    region->files = files;
    region->files[region->count++] = (int)index;
    region->size += p->assets[index].size;
    return 1;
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
        free(oldest->data);
        oldest->data = NULL;
        oldest->loaded = 0;
        p->used -= oldest->size;
        p->evicted++;
    }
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
    if (!p || selected || (unsigned)current >= REGION_COUNT || predicted < -1 || predicted >= REGION_COUNT)
        return -1;
    ++p->epoch;
    p->pending = p->spent = 0;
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

const uint8_t* region_data(const char* file, int* length) {
    return region_lookup(selected, file, length);
}

int64_t tenon_regions_metric(int64_t id, int32_t key) {
    Library* p = library(id);
    if (!p)
        return -1;
    const int64_t values[] = {p->used,p->budget,p->read,p->evicted,p->pending,p->deferred,p->spent,p->count};
    return (unsigned)key < sizeof(values) / sizeof(*values) ? values[key] : -1;
}

int64_t tenon_regions_total(int32_t key) {
    if ((unsigned)key >= 8)
        return -1;
    int64_t sum = 0;
    for (int i = 0; i < LIBRARIES; ++i)
        if (libraries[i].id)
            sum += tenon_regions_metric(libraries[i].id, key);
    return sum;
}
