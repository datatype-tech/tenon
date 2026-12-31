#ifndef TENON_PAGE_OUTPUT_H
#define TENON_PAGE_OUTPUT_H
#include "page_format.h"

#ifdef TENON_EDITOR_WASM
/** A worker instance owns one bounded TVG. Only a committed file is exposed to JS. */
typedef struct {
    unsigned char* bytes;
    size_t start, capacity, length;
    bool writing;
} TvOutput;
static TvOutput result;

__attribute__((export_name("stage_pages"))) unsigned char* stage_pages(void) {
    return result.writing ? NULL : result.bytes;
}

__attribute__((export_name("stage_page_bytes"))) uint32_t stage_page_bytes(void) {
    return result.writing ? 0 : (uint32_t)result.length;
}

static TvOutput* tv_create(const char* path, size_t offset) {
    if (result.writing || result.bytes || strcmp(path, "draft.tvg"))
        return NULL;
    result = (TvOutput){.start = offset, .length = offset, .writing = true};
    return &result;
}

static bool tv_append(TvOutput* out, const void* data, size_t size) {
    const size_t limit = 32u << 20;
    if (size > limit - out->length)
        return false;
    size_t end = out->length + size;
    if (out->capacity < end) {
        size_t next = out->capacity ? out->capacity : 4096;
        while (next < end)
            next *= 2;
        void* bytes = realloc(out->bytes, next);
        if (!bytes)
            return false;
        out->capacity = next;
        out->bytes = bytes;
    }
    memcpy(out->bytes + out->length, data, size);
    out->length = end;
    return true;
}

static bool tv_close(TvOutput* out, const TvHeader* header, const TvEntry* nodes, bool commit) {
    if (!commit || !out->bytes || out->length != header->length ||
        out->start != sizeof(*header) + sizeof(*nodes) * header->count) {
        free(out->bytes);
        *out = (TvOutput){0};
        return false;
    }
    memcpy(out->bytes, header, sizeof(*header));
    memcpy(out->bytes + sizeof(*header), nodes, out->start - sizeof(*header));
    out->writing = false;
    return true;
}

#else
#include <stdio.h>

typedef struct {
    FILE* stream;
    char path[];
} TvOutput;

/** Create exclusively so failed writes can only retire their own temporary output. */
static TvOutput* tv_create(const char* path, size_t offset) {
    TvOutput* out = malloc(sizeof(TvOutput) + strlen(path) + 1);
    if (!out)
        return NULL;
    strcpy(out->path, path);
    out->stream = fopen(path, "wbx");
    if (out->stream && !fseek(out->stream, (long)offset, SEEK_SET))
        return out;
    if (out->stream) {
        fclose(out->stream);
        remove(path);
    }
    free(out);
    return NULL;
}

static bool tv_append(TvOutput* out, const void* data, size_t size) {
    return fwrite(data, 1, size, out->stream) == size;
}

static bool tv_close(TvOutput* out, const TvHeader* header, const TvEntry* nodes, bool commit) {
    bool ok = commit && !fseek(out->stream, 0, SEEK_SET) &&
              tv_append(out, header, sizeof(*header)) &&
              tv_append(out, nodes, sizeof(*nodes) * header->count);
    if (fclose(out->stream))
        ok = false;
    if (!ok)
        remove(out->path);
    free(out);
    return ok;
}
#endif
#endif
