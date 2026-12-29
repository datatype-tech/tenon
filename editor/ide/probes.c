// Only linked into a local Web debugging session. No allocation and no
// interaction with the game's std.ok() status, even on a disabled probe.
#include <stdint.h>
#define HOST(name) __attribute__((import_module("tenon"), import_name(name)))
HOST("inspectLine") extern int selected(int id);
HOST("inspectValue") extern void observe(const char* key, int type, double value, int64_t bits, const char* text);
HOST("suspendLine") extern int suspend_at(int id);

int32_t tenon_debug_enter(int32_t id) {
    return selected(id);
}

int32_t tenon_debug_stop(int32_t id) {
    return suspend_at(id);
}

int32_t tenon_debug_real(const char* label, double value) {
    observe(label, 0, value, 0, 0);
    return 1;
}

int32_t tenon_debug_whole(const char* label, int64_t value) {
    observe(label, 1, 0, value, 0);
    return 1;
}

int32_t tenon_debug_flag(const char* label, int32_t value) {
    observe(label, 2, value, 0, 0);
    return 1;
}

int32_t tenon_debug_text(const char* label, const char* value) {
    observe(label, 3, 0, 0, value);
    return 1;
}
