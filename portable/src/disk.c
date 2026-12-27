#include "monitor.h"
#include "desktop.h"
#include "storage.h"
#include <stdio.h>
#include <errno.h>
#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <direct.h>
#include <process.h>
#define mkdir_one(dir) _mkdir(dir)
#define pid() _getpid()
#else
#include <sys/stat.h>
#include <unistd.h>
#define mkdir_one(dir) mkdir(dir, 0700)
#define pid() getpid()
#endif

static int location(char* path, size_t cap, const char* key) {
    int n;
    if (!strcmp(key, "record.tnr") || !strcmp(key, "replay.tnr")) {
        const char* file = !strcmp(key, "record.tnr") ? record_file : input_file;
        if (!file)
            return 0;
        n = snprintf(path, cap, "%s", file);
    } else {
        if (!save_dir || strncmp(key, "saves/", 6))
            return 0;
        n = snprintf(path, cap, "%s/%s", save_dir, key + 6);
    }
    return n > 0 && (size_t)n < cap;
}
int port_fetch(const char* key, char* out, int capacity) {
    char path[4096];
    if (!location(path, sizeof(path), key))
        return -1;
    FILE* file = fopen(path, "rb");
    if (!file)
        return -1;
    long n = fseek(file, 0, SEEK_END) ? -1 : ftell(file);
    if (n > SAVE_LIMIT)
        n = -1;
    if (out && n >= 0) {
        rewind(file);
        if (n > capacity || fread(out, 1, n, file) != (size_t)n)
            n = -1;
    }
    fclose(file);
    return (int)n;
}
int port_make_parents(char* path) {
    for (char* p = path + 1; *p; ++p) {
        if (*p != '/' && *p != '\\')
            continue;
        if (p[-1] == ':')
            continue;
        char separator = *p;
        *p = 0;
        int ok = mkdir_one(path) == 0 || errno == EEXIST;
        *p = separator;
        if (!ok)
            return 0;
    }
    return 1;
}
int port_store(const char* key, const char* data, int size) {
    char path[4096], temp[4140];
    if (!location(path, sizeof(path), key) || !port_make_parents(path))
        return 0;
    snprintf(temp, sizeof(temp), "%s.new-%lu", path, (unsigned long)pid());
    FILE* file = fopen(temp, "wb");
    if (!file)
        return 0;
    int ok = fwrite(data, 1, size, file) == (size_t)size;
    if (fclose(file))
        ok = 0;
#ifdef _WIN32
    if (ok)
        ok = MoveFileExA(temp, path, MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH) != 0;
#else
    if (ok)
        ok = rename(temp, path) == 0;
#endif
    if (!ok)
        remove(temp);
    return ok;
}
