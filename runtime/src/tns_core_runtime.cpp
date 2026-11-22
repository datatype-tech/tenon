#include "tns_core_runtime.h"

namespace {
constexpr TenonRuntimeInfo kInfo{1, 1, "TNSCoreRuntime"};
bool g_initialized = false;
}

extern "C" const TenonRuntimeInfo* tns_core_runtime_info(void)
{
    return &kInfo;
}

extern "C" int tns_core_runtime_initialize(void)
{
    g_initialized = true;
    return 0;
}

extern "C" void tns_core_runtime_shutdown(void)
{
    g_initialized = false;
}
