/** Keep metadata embedded. No network task keeps a pointer into Wasm memory. */
#ifndef TENON_PORTABLE
#define _XOPEN_SOURCE 700
#endif
#include "regions.h"
#include "page_format.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#ifdef TENON_PORTABLE
#ifdef __wasm__
__attribute__((import_module("tenon"), import_name("seconds")))
#endif
extern double
port_seconds(void);
double tenon_regions_clock(void) {
    return port_seconds();
}
#else
#include <time.h>
double tenon_regions_clock(void) {
    struct timespec t;
    return clock_gettime(CLOCK_MONOTONIC, &t) == 0 ? t.tv_sec + t.tv_nsec * 1e-9 : 0.0;
}
#endif

#ifdef TENON_PORTABLE
#include "resources.h"
char* region_path(const char* path) {
    const PortAsset* entry = port_lookup(path);
    if (!entry)
        return NULL;
    size_t size = strlen(entry->name) + 1;
    char* copy = malloc(size);
    if (copy)
        memcpy(copy, entry->name, size);
    return copy;
}

static uint32_t word(const void* p) {
    uint32_t value;
    memcpy(&value, p, sizeof(value));
    return value;
}

bool region_info(RegionFile* file) {
    const PortAsset* entry = port_lookup(file->path);
    if (!entry)
        return false;
    /** Embedded resources are immediately available to the normal readers. */
    if (entry->length >= 0)
        return true;
    const uint8_t* data = port_data + entry->offset;
    if (entry->length > -44 || memcmp(data, "TRF1", 4))
        return false;
    uint32_t size = word(data + 4);
    if (!size || size > 512u * 1024u * 1024u)
        return false;
    uint32_t count = (size + REGION_BLOCK - 1) / REGION_BLOCK;
    if (8u + count * 36u != (uint32_t) - (int64_t)entry->length)
        return false;
    file->table = data + 8;
    file->size = size;
    return true;
}

int region_block(RegionFile* f, uint32_t length) {
    uint32_t i = f->loaded / REGION_BLOCK;
    const uint8_t* key = f->table + 36 * i;
    uint8_t* dst = f->data + f->loaded;
    int ok = port_block_read(key, dst, length);
#ifdef __wasm__
    if (!ok) {
        /** The importer deduplicates the current request. Submit it again as a
         * hint in case all four HTTP slots were busy. Only digests are queued. */
        for (uint32_t j = i; j < i + 16 && j * REGION_BLOCK < f->size; ++j)
            port_block_read(f->table + 36 * j, NULL, 0);
    }
#endif
    if (ok == 1 && tv_check(dst, length) != word(key + 32))
        return -1;
    return ok;
}
#else
#include <sys/stat.h>

char* region_path(const char* path) {
    return realpath(path, NULL);
}

bool region_info(RegionFile* file) {
    struct stat info;
    if (stat(file->path, &info) != 0 || !S_ISREG(info.st_mode) || info.st_size <= 0 ||
        info.st_size > 512 * 1024 * 1024)
        return false;
    file->size = (uint32_t)info.st_size;
    return true;
}

int region_block(RegionFile* f, uint32_t length) {
    FILE* in = fopen(f->path, "rb");
    if (!in)
        return -1;
    bool ok =
        fseek(in, f->loaded, SEEK_SET) == 0 && fread(f->data + f->loaded, 1, length, in) == length;
    fclose(in);
    return ok ? 1 : -1;
}
#endif

const RegionFile* region_lookup(const Library* selected, const char* file) {
    if (!selected || !file)
        return NULL;
    char* path = region_path(file);
    if (!path)
        return NULL;
    const RegionFile* match = NULL;
    for (unsigned i = 0; i < selected->count; ++i) {
        RegionFile* f = selected->assets + i;
        if (f->data && f->loaded == f->size && !strcmp(f->path, path)) {
            match = f;
            break;
        }
    }
    free(path);
    return match;
}

int region_add(Library* p, int32_t group, const char* file) {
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

const uint8_t* region_data(const char* file, int* length) {
    const RegionFile* f = region_lookup(region_current(), file);
    if (f)
        *length = (int)f->size;
    return f ? f->data : NULL;
}

uint64_t region_serial(const char* file) {
    const RegionFile* f = region_lookup(region_current(), file);
    return f ? f->serial : 0;
}

void region_reused(uint32_t bytes) {
    Library* selected = region_current();
    if (selected) {
        selected->reused++;
        selected->reused_bytes += bytes;
    }
}
