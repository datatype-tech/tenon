// Keep metadata embedded. No network task keeps a pointer into Wasm memory.
#ifndef TENON_PORTABLE
#define _XOPEN_SOURCE 700
#endif
#include "regions.h"
#include "page_format.h"
#include <stdio.h>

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
    // Embedded resources are immediately available to the normal readers.
    if (entry->length >= 0)
        return true;
    const uint8_t* data = port_data + entry->offset;
    if (entry->length > -44 || memcmp(data, "TRF1", 4))
        return false;
    uint32_t size = word(data + 4);
    if (!size || size > 512u * 1024u * 1024u)
        return false;
    uint32_t count = (size + REGION_BLOCK - 1) / REGION_BLOCK;
    if (8u + count * 36u != (uint32_t)-(int64_t)entry->length)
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
        // Queue nearby blocks but never exceed the shared HTTP queue.
        for (uint32_t j = i + 1; j < i + 4 && j * REGION_BLOCK < f->size; ++j)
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
    bool ok = fseek(in, f->loaded, SEEK_SET) == 0 &&
              fread(f->data + f->loaded, 1, length, in) == length;
    fclose(in);
    return ok ? 1 : -1;
}
#endif

const uint8_t* region_lookup(const Library* selected, const char* file, int* length) {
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
    if (match)
        *length = (int)match->size;
    return match ? match->data : NULL;
}
