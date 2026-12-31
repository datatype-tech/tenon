#ifndef __wasm__
#include "review.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <fcntl.h>
#ifdef _WIN32
#include <io.h>
#else
#include <unistd.h>
#endif

/** Small, uncompressed ZIP files contain at most 32 PNGs and one JSON index. */
typedef struct {
    char name[32];
    unsigned char* data;
    uint32_t length, crc, offset;
} Entry;

enum { ENTRY_LIMIT = 33, BYTE_LIMIT = 64 * 1024 * 1024 };
static Entry files[ENTRY_LIMIT];
static uint32_t used, count;

/** Take ownership even on failure. No file is opened until the entire frame range is present. */
bool review_add(const char* name, unsigned char* data, int length) {
    size_t n = strlen(name);
    if (count == ENTRY_LIMIT || !n || n >= sizeof files[0].name || !data || length <= 0 ||
        used > BYTE_LIMIT - 8192 || (unsigned)length > BYTE_LIMIT - 8192 - used) {
        free(data);
        return false;
    }
    Entry* file = files + count++;
    memcpy(file->name, name, n + 1);
    file->data = data;
    file->length = length;
    file->crc = port_png_crc(data, length);
    file->offset = used;
    used += 30 + (uint32_t)n + (uint32_t)length;
    return true;
}

static void word(unsigned char* dst, uint32_t n) {
    for (int i = 0; i < 4; ++i)
        dst[i] = (unsigned char)(n >> (8 * i));
}

static bool emit(FILE* fp, bool index, const Entry* file) {
    unsigned char block[46] = {0};
    size_t n = strlen(file->name);
    word(block, index ? 0x02014b50 : 0x04034b50);
    if (index) {
        block[4] = 20;
        word(block + 42, file->offset);
    }
    unsigned char* header = block + (index ? 6 : 4);
    header[0] = 20;
    header[8] = 33;
    word(header + 10, file->crc);
    word(header + 14, file->length);
    word(header + 18, file->length);
    header[22] = (unsigned char)n;
    return fwrite(block, index ? 46 : 30, 1, fp) && fwrite(file->name, n, 1, fp) &&
           (index || fwrite(file->data, file->length, 1, fp));
}

/** Publish only to a new path. Preserve an existing archive after cancellation or a duplicate run. */
static bool write_zip(const char* path) {
#ifdef _WIN32
    int fd = _open(path, _O_CREAT | _O_EXCL | _O_WRONLY | _O_BINARY, 0600);
#else
    int fd = open(path, O_CREAT | O_EXCL | O_WRONLY, 0644);
#endif
    if (fd < 0)
        return false;
    FILE* fp = fdopen(fd, "wb");
    bool ok = fp != NULL;
    uint32_t directory = 0;
    for (unsigned i = 0; ok && i < count; ++i)
        ok = emit(fp, false, files + i);
    for (unsigned i = 0; ok && i < count; ++i) {
        ok = emit(fp, true, files + i);
        directory += 46 + (unsigned)strlen(files[i].name);
    }
    if (fp) {
        unsigned char end[22] = {0x50, 0x4b, 5, 6};
        end[8] = end[10] = (unsigned char)count;
        word(end + 12, directory);
        word(end + 16, used);
        ok = ok && fwrite(end, sizeof end, 1, fp) && !ferror(fp);
        ok = !fclose(fp) && ok;
    } else
        close(fd);
    if (!ok)
        remove(path);
    return ok;
}

bool review_finish(const char* path) {
    bool ok = path && count && write_zip(path);
    for (unsigned i = 0; i < count; ++i)
        free(files[i].data);
    used = count = 0;
    return ok;
}
#endif
