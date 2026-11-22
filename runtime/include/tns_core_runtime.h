#pragma once

#include "tenon_runtime_export.h"

#if defined(__cplusplus)
extern "C" {
#endif

TNS_CORE_RUNTIME_API const TenonRuntimeInfo* tns_core_runtime_info(void);
TNS_CORE_RUNTIME_API int tns_core_runtime_initialize(void);
TNS_CORE_RUNTIME_API void tns_core_runtime_shutdown(void);

#if defined(__cplusplus)
}
#endif
