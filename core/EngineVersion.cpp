#include "tenon/TenonEngine.h"

#define TENON_VERSION_MAJOR 0
#define TENON_VERSION_MINOR 3
#define TENON_VERSION_PATCH 0
#define TENON_STRINGIFY_INNER(value) #value
#define TENON_STRINGIFY(value) TENON_STRINGIFY_INNER(value)
#define TENON_VERSION_STRING                                                   \
    TENON_STRINGIFY(TENON_VERSION_MAJOR) "." TENON_STRINGIFY(TENON_VERSION_MINOR) \
        "." TENON_STRINGIFY(TENON_VERSION_PATCH)

extern "C" uint32_t tenon_api_version(void)
{
    return TENON_API_VERSION;
}

extern "C" const char* tenon_version_string(void)
{
    return TENON_VERSION_STRING;
}
