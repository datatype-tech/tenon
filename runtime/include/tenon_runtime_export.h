#pragma once

#if defined(_WIN32) || defined(__CYGWIN__)
  #define TENON_DLL_EXPORT __declspec(dllexport)
  #define TENON_DLL_IMPORT __declspec(dllimport)
#else
  #define TENON_DLL_EXPORT __attribute__((visibility("default")))
  #define TENON_DLL_IMPORT __attribute__((visibility("default")))
#endif

#if defined(TNS_CORE_RUNTIME_BUILD)
  #define TNS_CORE_RUNTIME_API TENON_DLL_EXPORT
#elif defined(TNS_CORE_RUNTIME_SHARED)
  #define TNS_CORE_RUNTIME_API TENON_DLL_IMPORT
#else
  #define TNS_CORE_RUNTIME_API TENON_DLL_IMPORT
#endif

#if defined(TNS_MOD_RUNTIME_BUILD)
  #define TNS_MOD_RUNTIME_API TENON_DLL_EXPORT
#else
  #define TNS_MOD_RUNTIME_API TENON_DLL_IMPORT
#endif

#if defined(T_RUNTIME_BUILD)
  #define T_RUNTIME_API TENON_DLL_EXPORT
#else
  #define T_RUNTIME_API TENON_DLL_IMPORT
#endif

#if defined(T_DEPS_BUILD)
  #define T_DEPS_API TENON_DLL_EXPORT
#elif defined(T_DEPS_SHARED)
  #define T_DEPS_API TENON_DLL_IMPORT
#else
  #define T_DEPS_API TENON_DLL_IMPORT
#endif

#if defined(__cplusplus)
extern "C" {
#endif

typedef struct TenonRuntimeInfo {
    unsigned int abi_version;
    unsigned int runtime_version;
    const char* name;
} TenonRuntimeInfo;

#if defined(__cplusplus)
}
#endif
