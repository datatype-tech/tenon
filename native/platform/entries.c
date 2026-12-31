#define _POSIX_C_SOURCE 200809L
#include "../platform.h"
#include <sys/stat.h>

/** Classify a directory entry without following symlinks during project validation. */
int32_t tenon_platform_entry_kind(const char* path) {
    struct stat info;
    if (!path || lstat(path, &info))
        return -1;
    if (S_ISREG(info.st_mode))
        return 1;
    return S_ISDIR(info.st_mode) ? 2 : 0;
}
