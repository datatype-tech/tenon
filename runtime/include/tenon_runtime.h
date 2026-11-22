#pragma once

#include "tenon_runtime_export.h"
#include "tns_core_runtime.h"

#if defined(__cplusplus)
extern "C" {
#endif

T_RUNTIME_API const TenonRuntimeInfo* tenon_runtime_info(void);
T_RUNTIME_API int tenon_runtime_initialize(void);
T_RUNTIME_API void tenon_runtime_shutdown(void);

#if defined(__cplusplus)
}
#endif
