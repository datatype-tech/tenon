/** ABI 1 gives each module a small, independently balanced lifecycle. */
#include "t_deps.h"
#include "tns_core_runtime.h"
#include "tns_mod_runtime.h"
#include <limits.h>
#include <stdatomic.h>

#if defined(TNS_CORE_RUNTIME_BUILD)
#define API(name) tns_core_runtime_##name
#define MODULE "TNSCoreRuntime"
#elif defined(T_DEPS_BUILD)
#define API(name) tdeps_##name
#define MODULE "TDeps"
#elif defined(TNS_MOD_RUNTIME_BUILD)
#define API(name) tns_mod_runtime_##name
#define MODULE "TNSModRuntime"
#else
#error Select a Tenon ABI component
#endif

static atomic_uint clients;

const TenonRuntimeInfo* API(info)(void) {
    static const TenonRuntimeInfo info = {1, 1, MODULE};
    return &info;
}

int API(initialize)(void) {
#ifdef TNS_MOD_RUNTIME_BUILD
    if (tns_core_runtime_initialize())
        return 1;
#endif
    unsigned count = atomic_load(&clients);
    while (count != UINT_MAX)
        if (atomic_compare_exchange_weak(&clients, &count, count + 1))
            return 0;
#ifdef TNS_MOD_RUNTIME_BUILD
    tns_core_runtime_shutdown();
#endif
    return 1;
}

void API(shutdown)(void) {
    unsigned count = atomic_load(&clients);
    while (count) {
        if (atomic_compare_exchange_weak(&clients, &count, count - 1)) {
#ifdef TNS_MOD_RUNTIME_BUILD
            tns_core_runtime_shutdown();
#endif
            return;
        }
    }
}
