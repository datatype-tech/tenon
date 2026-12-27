#include "tenon_runtime.h"
#include "t_deps.h"
#include "tns_mod_runtime.h"
#include <string.h>

static int check(const TenonRuntimeInfo* module, const char* name) {
    return module && module->abi_version == 1 && module->runtime_version == 1 &&
           !strcmp(module->name, name);
}

int main(void) {
    if (!check(tdeps_info(), "TDeps") || !check(tns_core_runtime_info(), "TNSCoreRuntime"))
        return 1;
    if (tdeps_initialize() || tenon_runtime_initialize() || tenon_runtime_initialize())
        return 2;
#ifdef TEST_MOD
    if (!check(tns_mod_runtime_info(), "TNSModRuntime") || tns_mod_runtime_initialize())
        return 3;
    tns_mod_runtime_shutdown();
#endif
    tenon_runtime_shutdown();
    tdeps_shutdown();
    tenon_runtime_shutdown();
    if (tenon_runtime_symbol("tdeps_shutdown") || tenon_runtime_symbol("tns_mod_runtime_info"))
        return 4;
    return !check(tenon_runtime_info(), "TRuntime");
}
