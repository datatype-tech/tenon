#include "tns_mod_runtime.h"
#include "tns_core_runtime.h"

namespace {
constexpr TenonRuntimeInfo kInfo{1, 1, "TNSModRuntime"};
bool g_initialized = false;
}

extern "C" const TenonRuntimeInfo* tns_mod_runtime_info(void)
{
    return &kInfo;
}

extern "C" int tns_mod_runtime_initialize(void)
{
    if (tns_core_runtime_initialize() != 0)
        return 1;
    g_initialized = true;
    return 0;
}

extern "C" void tns_mod_runtime_shutdown(void)
{
    g_initialized = false;
}
