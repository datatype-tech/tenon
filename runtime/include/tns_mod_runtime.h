#pragma once

#include "tenon_runtime_export.h"

#if defined(__cplusplus)
extern "C" {
#endif

TNS_MOD_RUNTIME_API const TenonRuntimeInfo* tns_mod_runtime_info(void);
TNS_MOD_RUNTIME_API int tns_mod_runtime_initialize(void);
TNS_MOD_RUNTIME_API void tns_mod_runtime_shutdown(void);

#if defined(__cplusplus)
}
#endif
