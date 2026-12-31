/** Runtime ABI v1. The four-entry API never started a game or a script VM. */
#include "tenon_runtime.h"
#include "t_deps.h"
#include <string.h>

const TenonRuntimeInfo* tenon_runtime_info(void) {
    static const TenonRuntimeInfo info = {1, 1, "TRuntime"};
    return &info;
}

int tenon_runtime_initialize(void) {
    if (tns_core_runtime_initialize())
        return 1;
    if (tdeps_initialize()) {
        tns_core_runtime_shutdown();
        return 1;
    }
    return 0;
}

void tenon_runtime_shutdown(void) {
    tdeps_shutdown();
    tns_core_runtime_shutdown();
}

/** Keep lookup local even if a linked dependency publishes other symbols.
 * The legacy contract passes addresses through void* via memcpy. */
static void* address(void (*function)(void)) {
    void* result;
    _Static_assert(sizeof(result) == sizeof(function), "ABI v1 needs flat function pointers");
    memcpy(&result, &function, sizeof(result));
    return result;
}

void* tenon_runtime_symbol(const char* name) {
    if (!name)
        return NULL;
    if (!strcmp(name, "tenon_runtime_info"))
        return address((void (*)(void))tenon_runtime_info);
    if (!strcmp(name, "tenon_runtime_initialize"))
        return address((void (*)(void))tenon_runtime_initialize);
    if (!strcmp(name, "tenon_runtime_shutdown"))
        return address(tenon_runtime_shutdown);
    if (!strcmp(name, "tenon_runtime_symbol"))
        return address((void (*)(void))tenon_runtime_symbol);
    return NULL;
}
