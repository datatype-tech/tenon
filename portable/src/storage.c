#include "storage.h"
#include "resources.h"
#include <runtime.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int slot(const char* path) {
    static const char alphabet[] =
        "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-";
    if (!path || strncmp(path, "saves/", 6))
        return 0;
    const char* name = path + 6;
    size_t n = strspn(name, alphabet);
    return n > 0 && n <= 64 && !strcmp(name + n, ".json");
}
int port_saved(const char* path) {
    return slot(path) && port_fetch(path, NULL, 0) >= 0;
}
const char* port_read_text(const char* path, int* length) {
    if (!slot(path) && strcmp(path, "replay.tnr"))
        return (const char*)port_asset(path, length);
    int n = port_fetch(path, NULL, 0);
    if (n < 0 || n > SAVE_LIMIT)
        return NULL;
    char* contents = bid_alloc((size_t)n + 1);
    if (port_fetch(path, contents, n) != n)
        return NULL;
    contents[n] = 0;
    *length = n;
    return contents;
}
int32_t bid_fs_write(const char* path, const char* text) {
    bid_clear_error();
    size_t length = strlen(text);
    if (slot(path) && length <= SAVE_LIMIT && port_store(path, text, (int)length))
        return 1;
    bid_fail("cannot save %s", path);
    return 0;
}

typedef struct {
    const char* path;
    const char* src;
    char* data;
    int cursor, size, capacity;
    int write, closed, eof, error;
} Stream;

static void cleanup(void* data) {
    Stream* s = data;
    free(s->data);
    s->data = NULL;
}
void* bid_io_open(const char* path, const char* mode) {
    bid_clear_error();
    Stream* s = bid_alloc(sizeof(Stream));
    s->path = path;
    if (!strcmp(mode, "r")) {
        s->src = port_read_text(path, &s->size);
        if (s->src && !memchr(s->src, 0, s->size) && bid_utf8(s->src))
            return s;
    } else if (!strcmp(mode, "w") && (slot(path) || !strcmp(path, "record.tnr"))) {
        s->write = 1;
        bid_cleanup(cleanup, s);
        return s;
    }
    bid_fail("cannot open %s for %s", path, mode);
    return NULL;
}
int32_t bid_io_put(void* handle, const char* text) {
    Stream* s = handle;
    bid_clear_error();
    if (!s || !s->write || s->closed || s->error) {
        bid_fail("invalid write stream");
        return 0;
    }
    size_t n = strlen(text);
    if (n > (size_t)(SAVE_LIMIT - s->size)) {
        s->error = 1;
        bid_fail("save too large");
        return 0;
    }
    int end = s->size + (int)n;
    if (end > s->capacity) {
        int capacity = 4096;
        while (capacity < end)
            capacity *= 2;
        char* data = realloc(s->data, capacity);
        if (!data)
            bid_exhausted();
        s->data = data;
        s->capacity = capacity;
    }
    if (n)
        memcpy(s->data + s->size, text, n);
    s->size = end;
    return 1;
}
const char* bid_io_read(void* handle) {
    Stream* s = handle;
    bid_clear_error();
    if (!s || s->write || s->closed) {
        bid_fail("invalid read stream");
        return "";
    }
    if (s->cursor == s->size) {
        s->eof = 1;
        return "";
    }
    const char* start = s->src + s->cursor;
    int n = s->size - s->cursor;
    const char* end = memchr(start, '\n', n);
    if (end) {
        n = end - start;
        s->cursor += n + 1;
        if (n && start[n - 1] == '\r')
            --n;
    } else {
        s->cursor = s->size;
        s->eof = 1;
    }
    return bid_copy(start, n);
}
int32_t bid_io_eof(void* handle) {
    Stream* s = handle;
    bid_clear_error();
    return s && !s->closed && !s->write && s->eof;
}
int32_t bid_io_close(void* handle) {
    Stream* s = handle;
    bid_clear_error();
    if (!s || s->closed) {
        bid_fail("invalid stream");
        return 0;
    }
    s->closed = 1;
    if (!s->write)
        return 1;
    int saved = !s->error && port_store(s->path, s->data ? s->data : "", s->size);
    if (!saved)
        bid_fail("cannot save %s", s->path);
    cleanup(s);
    return saved;
}
