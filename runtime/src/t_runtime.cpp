#include "tenon_runtime.h"
#include "t_deps.h"

namespace {
constexpr TenonRuntimeInfo kInfo{1, 1, "TRuntime"};
bool g_initialized = false;
}

extern "C" const TenonRuntimeInfo* tenon_runtime_info(void)
{
    return &kInfo;
}

extern "C" int tenon_runtime_initialize(void)
{
    if (tns_core_runtime_initialize() != 0)
        return 1;
    if (tdeps_initialize() != 0) {
        tns_core_runtime_shutdown();
        return 1;
    }
    g_initialized = true;
    return 0;
}

extern "C" void tenon_runtime_shutdown(void)
{
    g_initialized = false;
    tdeps_shutdown();
    tns_core_runtime_shutdown();
}
