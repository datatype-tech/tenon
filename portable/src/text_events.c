#include "text_events.h"
#include <string.h>

typedef struct {
    char bytes[TEXT_CAP + 1];
    int code, mark;
} Edit;
static Edit current;
static unsigned offset;

#if defined(__wasm__)
#define HOST(name) __attribute__((import_module("tenon"), import_name(#name)))
HOST(writing) extern int browser_writing(int mode, double x, double y, double h);
HOST(edit) extern int browser_edit(char* out, int capacity);
HOST(selection) extern void browser_selection(const char* text, int size);

int32_t tenon_platform_writing(int32_t mode, double x, double y, double h) {
    if (mode != 2)
        memset(&current, 0, sizeof(current));
    return browser_writing(mode, x, y, h);
}
int32_t tenon_platform_edit(void) {
    offset = 0;
    current.mark = -1;
    current.bytes[0] = 0;
    return browser_edit(current.bytes, TEXT_CAP);
}
int32_t tenon_platform_clipboard(int32_t copy, const char* selection) {
    if (!copy && selection)
        browser_selection(selection, (int)strlen(selection));
    return !copy;
}
#else
enum { CAPACITY = 64 };
static Edit queue[CAPACITY];
static unsigned begin, size;
static bool active, composing;

bool text_active(void) {
    return active;
}
bool text_composing(void) {
    return composing;
}
void text_reset(bool enabled) {
    begin = size = offset = 0;
    active = enabled;
    composing = false;
    memset(queue, 0, sizeof(queue));
    memset(&current, 0, sizeof(current));
}
void text_post(int code, const char* utf8, int mark) {
    if (!active || !code)
        return;
    /** Coalesce successive in-progress updates, never committed edits. */
    unsigned slot = (begin + size) % CAPACITY;
    unsigned prev = (slot + CAPACITY - 1) % CAPACITY;
    if (code == TEXT_PREEDIT && size && queue[prev].code == TEXT_PREEDIT)
        slot = prev;
    else if (size == CAPACITY)
        return;
    else
        ++size;
    Edit* event = queue + slot;
    event->code = code;
    event->mark = mark;
    unsigned n = 0;
    if (utf8)
        while (n < TEXT_CAP && utf8[n])
            ++n;
    if (n)
        memcpy(event->bytes, utf8, n);
    event->bytes[n] = 0;
    if (code == TEXT_PREEDIT || code == TEXT_COMMIT || code == TEXT_CANCEL)
        composing = code == TEXT_PREEDIT && n > 0;
}
int32_t tenon_platform_edit(void) {
    offset = 0;
    if (!size) {
        current.bytes[0] = 0;
        return 0;
    }
    current = queue[begin];
    begin = (begin + 1) % CAPACITY;
    size--;
    return current.code;
}
#endif

int32_t tenon_platform_mark(void) {
    return current.mark;
}

/** Never pass invalid scalars to BID. Drop a partial last character at the
 * clipboard byte limit. A malformed sequence cannot consume a later lead byte. */
int32_t tenon_platform_scalar(void) {
    const unsigned char* s = (const unsigned char*)current.bytes;
    while (offset < TEXT_CAP && s[offset]) {
        unsigned a = s[offset++];
        if (a < 128)
            return (int32_t)a;
        if (a < 0xc2 || a > 0xf4)
            continue;
        unsigned need = a < 0xe0 ? 1 : a < 0xf0 ? 2 : 3;
        unsigned v = a & (63u >> need);
        unsigned i = 0;
        while (i < need && offset < TEXT_CAP && (s[offset] & 0xc0) == 0x80) {
            v = (v << 6) | (s[offset++] & 63);
            i++;
        }
        if (i == need && (need < 2 || v >= 0x800) && (need < 3 || v >= 0x10000) &&
            !(v >= 0xd800 && v <= 0xdfff) && v <= 0x10ffff)
            return (int32_t)v;
    }
    return 0;
}
