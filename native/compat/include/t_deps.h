#pragma once

#include "tenon_runtime_export.h"

#if defined(__cplusplus)
extern "C" {
#endif

T_DEPS_API const TenonRuntimeInfo* tdeps_info(void);
T_DEPS_API int tdeps_initialize(void);
T_DEPS_API void tdeps_shutdown(void);

#if defined(__cplusplus)
}
#endif
