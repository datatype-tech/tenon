#include "resources.h"
#include "storage.h"
#include <runtime.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int separator(char c) {
    return c == '/' || c == '\\';
}

int32_t bid_path_is_absolute(const char* path) {
    return separator(path[0]) || (path[0] && path[1] == ':');
}

/** POSIX virtual paths on all targets. Pack entries never contain dot segments. */
static char* join(const char* base, const char* path) {
    if (bid_path_is_absolute(path))
        base = "";
    char* result = bid_alloc(strlen(base) + strlen(path) + 4);
    int root = separator(*base) || separator(*path);
    int n = root;
    result[0] = '/';
    for (int i = 0; i < 2; ++i) {
        const char* p = i ? path : base;
        while (*p) {
            while (separator(*p))
                ++p;
            const char* start = p;
            while (*p && !separator(*p))
                ++p;
            int len = (int)(p - start);
            if (!len || (len == 1 && *start == '.'))
                continue;
            if (len == 2 && !memcmp(start, "..", 2)) {
                int k = n;
                while (k > root && result[k - 1] != '/')
                    --k;
                if (n > root && (n - k != 2 || memcmp(result + k, "..", 2))) {
                    n = k > root ? k - 1 : root;
                    continue;
                }
                if (root)
                    continue;
            }
            if (n > root)
                result[n++] = '/';
            memcpy(result + n, start, len);
            n += len;
        }
    }
    if (!n)
        result[n++] = '.';
    result[n] = 0;
    return result;
}
const char* bid_path_join(const char* base, const char* path) {
    return join(base, path);
}
const char* bid_path_normalize(const char* path) {
    return join("", path);
}
const char* bid_path_basename(const char* path) {
    const char* p = join("", path);
    const char* slash = strrchr(p, '/');
    return slash && slash[1] ? slash + 1 : p;
}
const char* bid_path_dirname(const char* path) {
    char* p = join("", path);
    char* slash = strrchr(p, '/');
    if (!slash)
        return ".";
    if (slash == p)
        return "/";
    *slash = 0;
    return p;
}

static const PortAsset* locate(const char* path, const unsigned char** base) {
    *base = port_data;
    if (!path || !*path || bid_path_is_absolute(path))
        return NULL;
    if (strstr(path, "./") || strchr(path, '\\') || strstr(path, "//"))
        path = join("", path);
#ifdef TENON_EDITOR_WASM
    for (const PortAsset* it = editor_index; it && it->name; ++it) {
        if (!strcmp(it->name, path)) {
            *base = editor_data;
            return it;
        }
    }
#endif
    for (const PortAsset* it = port_index; it->name; ++it) {
        if (!strcmp(it->name, path))
            return it;
    }
    return NULL;
}

/** The reader may release heap-backed region copies. Neither the compiled
 * pack nor an editor's injected pack transfers ownership of its contents. */
static int packed(const PortAsset* index, const unsigned char* base, const void* data) {
    for (const PortAsset* it = index; it && it->name; ++it)
        if (it->length >= 0 && data == base + it->offset)
            return 1;
    return 0;
}
int port_embedded(const void* data) {
#ifdef TENON_EDITOR_WASM
    if (packed(editor_index, editor_data, data))
        return 1;
#endif
    return packed(port_index, port_data, data);
}

const PortAsset* port_lookup(const char* path) {
    const unsigned char* base;
    return locate(path, &base);
}

const unsigned char* port_asset(const char* path, int* size) {
    const unsigned char* base;
    const PortAsset* entry = locate(path, &base);
    /** Negative sizes identify streamed descriptors. Only a ready, selected
     * region exposes those bytes to the synchronous model and image readers. */
    *size = entry && entry->length >= 0 ? entry->length : 0;
    return entry && entry->length >= 0 ? base + entry->offset : NULL;
}
const char* bid_fs_read(const char* path) {
    int size;
    bid_clear_error();
    const char* bytes = port_read_text(path, &size);
    if (!bytes || memchr(bytes, 0, size) || !bid_utf8((const char*)bytes)) {
        bid_fail("cannot read text asset %s", path);
        return "";
    }
    /** Pack entries are zero terminated, including empty text files. */
    return (const char*)bytes;
}
int32_t bid_fs_exists(const char* path) {
    int size;
    bid_clear_error();
    return port_asset(path, &size) != NULL || port_saved(path);
}
int32_t bid_io_write_error(const char* text) {
    bid_clear_error();
    return fputs(text, stderr) >= 0;
}
int32_t bid_io_write(const char* text) {
    bid_clear_error();
    return fputs(text, stdout) >= 0;
}
#ifdef _WIN32
void bid_win_error(const char* message) {
    fputs(message, stderr);
}
#endif
