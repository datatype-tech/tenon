/** Each query gets its own Wasm instance. Borrow two immutable UTF-8 buffers
 * from the inspector and stream the JSON result to its worker. */
#include "runtime.h"
#include <string.h>
#include <stdlib.h>

/** Bid's num64 ABI uses a 64-bit byte count even with wasm32 pointers. */
#undef bid_alloc
void* bid_alloc(uint64_t size) {
    if (size > SIZE_MAX)
        bid_exhausted();
    return port_arena_alloc((size_t)size);
}

static char* inputs[2];
__attribute__((import_module("tenon"), import_name("emit"))) extern void
emit(int channel, const char* text, size_t count);

__attribute__((export_name("input"))) char* input(int slot, size_t size) {
    if (slot < 0 || slot > 1 || size > (slot ? 3 : 16) * 1024 * 1024 || inputs[slot])
        return NULL;
    return inputs[slot] = calloc(size + 1, 1);
}

const char* bid_fs_read(const char* path) {
    bid_clear_error();
    const char* data = !strcmp(path, "mesh.tnav")    ? inputs[0]
                       : !strcmp(path, "query.json") ? inputs[1]
                                                     : NULL;
    if (!data)
        bid_fail("missing in-memory query input");
    return data ? data : "";
}

/** Validate relative model references while keeping the worker independent of a filesystem. */
int32_t bid_path_is_absolute(const char* path) {
    return *path == '/';
}

/** Level names are compared to the last component of the virtual filename.
 * The host has no directory lookup or file access. */
const char* bid_path_basename(const char* path) {
    bid_clear_error();
    const char* slash = strrchr(path, '/');
    return slash ? slash + 1 : path;
}

int32_t bid_io_write(const char* text) {
    bid_clear_error();
    emit(1, text, strlen(text));
    return 1;
}

int32_t bid_io_write_error(const char* text) {
    bid_clear_error();
    emit(2, text, strlen(text));
    return 1;
}
