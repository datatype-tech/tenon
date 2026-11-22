#include "core/ErrorState.h"

#include <cstdio>

namespace tenon {
namespace {

thread_local char g_last_error[1024] = {0};

} // namespace

void set_last_error(const char* message) noexcept
{
    if (message == nullptr || message[0] == '\0') {
        g_last_error[0] = '\0';
        return;
    }
    std::snprintf(g_last_error, sizeof(g_last_error), "%s", message);
}

const char* last_error() noexcept
{
    return g_last_error;
}

const char* result_string(TenonResult result) noexcept
{
    switch (result) {
    case TENON_OK:
        return "ok";
    case TENON_ERROR_INVALID_ARGUMENT:
        return "invalid argument";
    case TENON_ERROR_OUT_OF_MEMORY:
        return "out of memory";
    case TENON_ERROR_NOT_INITIALIZED:
        return "not initialized";
    case TENON_ERROR_ALREADY_INITIALIZED:
        return "already initialized";
    case TENON_ERROR_PLATFORM:
        return "platform error";
    case TENON_ERROR_VULKAN_UNAVAILABLE:
        return "Vulkan unavailable";
    case TENON_ERROR_VULKAN:
        return "Vulkan error";
    case TENON_ERROR_UNSUPPORTED:
        return "unsupported";
    case TENON_ERROR_INTERNAL:
        return "internal error";
    case TENON_SKIP_FRAME:
        return "skip frame";
    }
    return "unknown result";
}

} // namespace tenon

extern "C" const char* tenon_result_string(TenonResult result)
{
    return tenon::result_string(result);
}

extern "C" const char* tenon_last_error(void)
{
    return tenon::last_error();
}
