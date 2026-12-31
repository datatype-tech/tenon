#pragma once

#include "tenon_runtime_export.h"
#include "tns_core_runtime.h"

#if defined(__cplusplus)
extern "C" {
#endif

T_RUNTIME_API const TenonRuntimeInfo* tenon_runtime_info(void);
T_RUNTIME_API int tenon_runtime_initialize(void);
T_RUNTIME_API void tenon_runtime_shutdown(void);

/** Address of a symbol exported by the TRuntime module, or NULL.
   The bits are a function address; copy them into a matching function
   pointer. NULL, an empty name, and names not exported by this module
   (including libc) return NULL. This is not a lifecycle flag. */
T_RUNTIME_API void* tenon_runtime_symbol(const char* name);

#if defined(__cplusplus)
}
#endif
