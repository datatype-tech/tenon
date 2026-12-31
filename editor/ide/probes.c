/** Only linked into a local Web debugging session. No allocation and no
 * interaction with the game's std.ok() status, even on a disabled probe. */
#include <stdint.h>
#define HOST(name) __attribute__((import_module("tenon"), import_name(name)))
HOST("inspectLine") extern int selected(int id);
HOST("inspectValue")
extern void observe(const char* key, int type, double value, int64_t bits, const char* text);
HOST("suspendLine") extern int suspend_at(int id);
HOST("debugPush") extern void push_frame(void);
HOST("debugPop") extern void pop_frame(void);
HOST("debugPending") extern int pending(int slot);
HOST("debugNumber") extern double number_at(int slot);
HOST("debugData") extern int64_t data_at(int slot, int index);

/** Only the generated assignment at a writable stop can read the submitted value. */
int32_t tenon_debug_pending(int32_t slot) {
    return pending(slot);
}

double tenon_debug_number(int32_t slot) {
    return number_at(slot);
}

int64_t tenon_debug_data(int32_t slot, int32_t index) {
    return data_at(slot, index);
}

void tenon_debug_push(void) {
    push_frame();
}

void tenon_debug_pop(void) {
    pop_frame();
}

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
