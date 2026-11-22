#include "render/FrameRenderer.h"

#include <new>
#include <string>

#include "core/ErrorState.h"

extern "C" void tenon_renderer_set_clear_color(TenonRenderer* renderer, float r,
                                               float g, float b, float a)
{
    if (renderer == nullptr) {
        return;
    }
    renderer->clear_color[0] = r;
    renderer->clear_color[1] = g;
    renderer->clear_color[2] = b;
    renderer->clear_color[3] = a;
}

extern "C" TenonResult tenon_renderer_recreate_swapchain(
    TenonRenderer* renderer)
{
    if (renderer == nullptr) {
        tenon::set_last_error("null renderer");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    if (renderer->frame_open) {
        tenon::set_last_error("cannot recreate the swapchain mid-frame");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    try {
        std::string error;
        if (!tenon::recreateRendererSwapchain(renderer, error)) {
            tenon::set_last_error(error.c_str());
            return TENON_ERROR_VULKAN;
        }
        return TENON_OK;
    } catch (const std::bad_alloc&) {
        tenon::set_last_error("out of memory recreating the swapchain");
        return TENON_ERROR_OUT_OF_MEMORY;
    } catch (...) {
        tenon::set_last_error("unexpected swapchain recreation failure");
        return TENON_ERROR_INTERNAL;
    }
}
