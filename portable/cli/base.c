/** Locate the host driver independently of the target architecture and cwd. */
#define _POSIX_C_SOURCE 200809L
#include <stdint.h>
#include <string.h>
#include <unistd.h>
#include "platform.h"

int32_t tenon_platform_base_byte(int32_t offset) {
    static char path[4097];
    static int length;
    if (!length) {
        ssize_t n = readlink("/proc/self/exe", path, sizeof path - 1);
        if (n <= 0 || (size_t)n == sizeof path - 1)
            return -1;
        char* slash = strrchr(path, '/');
        if (!slash)
            return -1;
        length = (int)(slash + 1 - path);
    }
    if (offset < 0 || offset >= length)
        return -1;
    return (unsigned char)path[offset];
}
