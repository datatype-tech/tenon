#ifndef TENON_PUBLIC_API_H
#define TENON_PUBLIC_API_H

#include <stdint.h>

#if defined(_WIN32)
#  if defined(TENON_ENGINE_BUILD)
#    define TENON_API __declspec(dllexport)
#  else
#    define TENON_API __declspec(dllimport)
#  endif
#else
#  define TENON_API __attribute__((visibility("default")))
#endif

#ifdef __cplusplus
extern "C" {
#endif

#define TENON_API_VERSION 3u
#define TENON_DEVICE_NAME_SIZE 256u

typedef enum TenonResult {
    TENON_OK = 0,
    TENON_ERROR_INVALID_ARGUMENT = 1,
    TENON_ERROR_OUT_OF_MEMORY = 2,
    TENON_ERROR_NOT_INITIALIZED = 3,
    TENON_ERROR_ALREADY_INITIALIZED = 4,
    TENON_ERROR_PLATFORM = 5,
    TENON_ERROR_VULKAN_UNAVAILABLE = 6,
    TENON_ERROR_VULKAN = 7,
    TENON_ERROR_UNSUPPORTED = 8,
    TENON_ERROR_INTERNAL = 9,
    TENON_SKIP_FRAME = 10
} TenonResult;

typedef struct TenonEngine TenonEngine;
typedef struct TenonWindow TenonWindow;
typedef struct TenonRenderer TenonRenderer;

#ifdef __cplusplus
}
#endif

#endif
