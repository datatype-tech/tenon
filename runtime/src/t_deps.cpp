#include "t_deps.h"

#if defined(TENON_HAS_ENGINE_DEPENDENCIES)
#include <SDL3/SDL.h>
#endif

namespace {
constexpr TenonRuntimeInfo kInfo{1, 1, "TDeps"};
bool g_initialized = false;
}

extern "C" const TenonRuntimeInfo* tdeps_info(void)
{
    return &kInfo;
}

extern "C" int tdeps_initialize(void)
{
    g_initialized = true;
    return 0;
}

extern "C" void tdeps_shutdown(void)
{
    g_initialized = false;
}
