/** Split TVG packs use embedded metadata and an always-resident root.
 * Payload names come from the block table, never from project path strings. */
#include "../../native/assets/page_cache.h"
#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#elif !defined(__wasm__)
#include <unistd.h>
#endif

enum { BLOCK = 65536, KEY = 32 };

static uint32_t address(const uint8_t* table, uint32_t index) {
    uint32_t addr;
    memcpy(&addr, table + index * 4, 4);
    return addr;
}

bool tv_blocks(TvStream* s) {
    unsigned last = s->header.count - 1;
    size_t end = sizeof(TvHeader) + s->header.count * sizeof(TvEntry);
    size_t length = s->nodes[last].length;
    size_t start = end + length + 4 * last;
    if (!last || start >= s->embedded)
        return false;
    const uint8_t* table = s->source + end + length;
    size_t capacity = s->embedded - start, large = 0;
    for (uint32_t i = 0; i < last; ++i) {
        uint32_t n = s->nodes[i].length;
        if (n > BLOCK) {
            if (n > capacity - large)
                return false;
            large += n;
        }
    }
    size_t blocks = (capacity - large) / KEY;
    if (!blocks || blocks > last || (capacity - large) % KEY)
        return false;
    for (uint32_t i = 0; i < last; i++) {
        uint32_t entry = address(table, i), size = s->nodes[i].length;
        if (size > BLOCK) {
            if (entry > large || size > large - entry)
                return false;
        } else if ((entry >> 16) >= blocks || size > BLOCK - (entry & 65535u))
            return false;
    }
    s->keys = s->source + start + large;
    s->coarse = s->source + end;
    return true;
}

#ifdef __wasm__
__attribute__((import_module("tenon"), import_name("meshBlock"))) extern int
fetch_block(const uint8_t* key, uint32_t offset, uint8_t* out, uint32_t length);

void tv_prefetch(const TvStream* s, uint32_t index) {
    unsigned last = s->header.count - 1;
    if (s->coarse && index < last && s->nodes[index].length <= BLOCK && !s->slots[index].data) {
        const uint8_t* table = s->coarse + s->nodes[last].length;
        const uint8_t* key = s->keys + (address(table, index) >> 16) * KEY;
        fetch_block(key, 0, NULL, 0);
    }
}
#else
/** Desktop players seek relative to their executable, independent of cwd.
 * Keep the module directory in wide characters on Windows. */
static FILE* file_for(const uint8_t* key) {
    static const char hex[] = "0123456789abcdef";
    char name[80] = "/pages/";
    for (int i = 0; i < KEY; i++) {
        name[7 + 2 * i] = hex[key[i] >> 4];
        name[8 + 2 * i] = hex[key[i] & 15];
    }
    memcpy(name + 7 + 2 * KEY, ".tpg", 5);
#ifdef _WIN32
    static wchar_t path[32768];
    DWORD length = GetModuleFileNameW(NULL, path, 32768);
    if (!length || length >= 32768)
        return NULL;
    wchar_t* p = wcsrchr(path, L'\\');
    if (!p || p - path + sizeof(name) > 32768)
        return NULL;
    for (int i = 0; i < (int)sizeof(name); i++)
        p[i] = name[i] == '/' ? L'\\' : (wchar_t)name[i];
    return _wfopen(path, L"rb");
#else
    char path[4096];
    ssize_t n = readlink("/proc/self/exe", path, sizeof(path) - 1);
    if (n <= 0 || (size_t)n >= sizeof(path) - 1)
        return NULL;
    path[n] = 0;
    char* p = strrchr(path, '/');
    if (!p || p - path + sizeof(name) > sizeof(path))
        return NULL;
    memcpy(p, name, sizeof(name));
    return fopen(path, "rb");
#endif
}

static int fetch_block(const uint8_t* key, uint32_t offset, uint8_t* out, uint32_t length) {
    FILE* f = file_for(key);
    if (!f)
        return TV_INVALID;
    bool ok = !fseek(f, offset, SEEK_SET) && fread(out, 1, length, f) == length;
    fclose(f);
    return ok ? TV_READY : TV_INVALID;
}
#endif

int port_block_read(const uint8_t* key, uint8_t* out, uint32_t length) {
    return fetch_block(key, 0, out, length);
}

int tv_payload(const TvStream* s, uint32_t index, const uint8_t** out) {
    const TvEntry* n = s->nodes + index;
    unsigned last = s->header.count - 1;
    if (!s->coarse) {
        *out = s->source + n->offset;
        return TV_READY;
    }
    if (index == last) {
        *out = s->coarse;
        return TV_READY;
    }
    /** Decoding is synchronous on the scene thread. An asynchronous fetch
     * returns pending and never retains this pointer across a Wasm resize. */
    static uint8_t scratch[BLOCK];
    const uint8_t* table = s->coarse + s->nodes[last].length;
    uint32_t block = address(table, index);
    if (n->length > BLOCK) {
        *out = table + last * 4 + block;
        return TV_READY;
    }
    const uint8_t* key = s->keys + (block >> 16) * KEY;
    *out = scratch;
    return fetch_block(key, block & 65535u, scratch, n->length);
}
