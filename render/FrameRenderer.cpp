#include "render/FrameRenderer.h"

#include <cstring>
#include <new>
#include <string>

#include "tenon/TenonMortis.h"

#include "core/EngineRuntime.h"
#include "core/ErrorState.h"
#include "platform/WindowHost.h"

namespace {

bool window_size(TenonWindow* window, uint32_t& width, uint32_t& height)
{
    int w = 0;
    int h = 0;
    if (window == nullptr || !window->backend) {
        return false;
    }
    window->backend->get_size(w, h);
    if (w <= 0 || h <= 0) {
        return false;
    }
    width = static_cast<uint32_t>(w);
    height = static_cast<uint32_t>(h);
    return true;
}

std::string vk_error(const char* what, VkResult result)
{
    return std::string(what) + " (VkResult " +
           std::to_string(static_cast<int>(result)) + ")";
}

bool recreateSwapchainInternal(TenonRenderer* renderer, std::string& error)
{
    uint32_t width = 0;
    uint32_t height = 0;
    if (!window_size(renderer->window, width, height)) {
        error = "window has no drawable area";
        return false;
    }
    if (renderer->context.device() != VK_NULL_HANDLE) {
        vkDeviceWaitIdle(renderer->context.device());
    }
    return renderer->swapchain.recreate(renderer->context, width, height,
                                        renderer->vsync, error);
}

void destroy_partial(TenonRenderer* renderer)
{
    if (renderer == nullptr) {
        return;
    }
    if (renderer->context.device() != VK_NULL_HANDLE) {
        vkDeviceWaitIdle(renderer->context.device());
        renderer->frame.shutdown(renderer->context.device());
        renderer->swapchain.shutdown(renderer->context.device());
    }
    renderer->context.shutdown();
    delete renderer;
}

} // namespace

extern "C" TenonRenderer* tenon_renderer_create(TenonEngine* engine,
                                                TenonWindow* window,
                                                const TenonRendererDesc* desc)
{
    if (engine == nullptr || !engine->initialized) {
        tenon::set_last_error("engine is not initialized");
        return nullptr;
    }
    if (window == nullptr || window->engine != engine) {
        tenon::set_last_error("window does not belong to this engine");
        return nullptr;
    }
    if (desc == nullptr || desc->struct_size != sizeof(TenonRendererDesc)) {
        tenon::set_last_error("invalid renderer descriptor");
        return nullptr;
    }

    try {
        TenonRenderer* renderer = new (std::nothrow) TenonRenderer;
        if (renderer == nullptr) {
            tenon::set_last_error("out of memory");
            return nullptr;
        }
        renderer->engine = engine;
        renderer->window = window;
        renderer->vsync = desc->vsync != 0;

        std::string error;
        if (!renderer->context.initialize(window,
                                          engine->desc.enable_validation != 0,
                                          error)) {
            tenon::set_last_error(error.c_str());
            destroy_partial(renderer);
            return nullptr;
        }

        uint32_t width = 0;
        uint32_t height = 0;
        if (!window_size(window, width, height)) {
            tenon::set_last_error("window has no drawable area");
            destroy_partial(renderer);
            return nullptr;
        }
        if (!renderer->swapchain.initialize(renderer->context, width, height,
                                            renderer->vsync, error)) {
            tenon::set_last_error(error.c_str());
            destroy_partial(renderer);
            return nullptr;
        }
        if (!renderer->frame.initialize(renderer->context,
                                        renderer->swapchain.image_count(),
                                        error)) {
            tenon::set_last_error(error.c_str());
            destroy_partial(renderer);
            return nullptr;
        }

        if (!tenon::engine_add_renderer(engine, renderer)) {
            tenon::set_last_error("failed to register renderer");
            destroy_partial(renderer);
            return nullptr;
        }
        return renderer;
    } catch (...) {
        tenon::set_last_error("out of memory");
        return nullptr;
    }
}

extern "C" void tenon_renderer_destroy(TenonRenderer* renderer)
{
    if (renderer == nullptr) {
        return;
    }
    if (renderer->mortis != nullptr) {
        tenon_mortis_destroy(renderer->mortis);
    }
    if (renderer->engine != nullptr) {
        tenon::engine_remove_renderer(renderer->engine, renderer);
    }
    if (renderer->context.device() != VK_NULL_HANDLE) {
        vkDeviceWaitIdle(renderer->context.device());
        renderer->frame.shutdown(renderer->context.device());
        renderer->swapchain.shutdown(renderer->context.device());
    }
    renderer->context.shutdown();
    delete renderer;
}

extern "C" TenonResult tenon_renderer_begin_frame(TenonRenderer* renderer)
{
    if (renderer == nullptr) {
        tenon::set_last_error("null renderer");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    if (renderer->mortis != nullptr) {
        tenon::set_last_error(
            "renderer has Mortis attached; use tenon_mortis_trace");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    if (renderer->frame_open) {
        tenon::set_last_error("frame is already open");
        return TENON_ERROR_INVALID_ARGUMENT;
    }

    uint32_t width = 0;
    uint32_t height = 0;
    if (!window_size(renderer->window, width, height)) {
        return TENON_SKIP_FRAME;
    }

    try {
        VkExtent2D extent = renderer->swapchain.extent();
        if (width != extent.width || height != extent.height) {
            std::string error;
            if (!recreateSwapchainInternal(renderer, error)) {
                tenon::set_last_error(error.c_str());
                return TENON_ERROR_VULKAN;
            }
        }

        std::string error;
        VkResult result = renderer->frame.begin(
            renderer->context, renderer->swapchain, renderer->clear_color,
            &renderer->image_index, error);
        if (result == VK_ERROR_OUT_OF_DATE_KHR) {
            if (!recreateSwapchainInternal(renderer, error)) {
                tenon::set_last_error(error.c_str());
                return TENON_ERROR_VULKAN;
            }
            result = renderer->frame.begin(
                renderer->context, renderer->swapchain,
                renderer->clear_color, &renderer->image_index, error);
        }
        if (result != VK_SUCCESS && result != VK_SUBOPTIMAL_KHR) {
            tenon::set_last_error(
                vk_error("frame begin failed", result).c_str());
            return TENON_ERROR_VULKAN;
        }
        renderer->frame_open = true;
        return TENON_OK;
    } catch (const std::bad_alloc&) {
        tenon::set_last_error("out of memory beginning frame");
        return TENON_ERROR_OUT_OF_MEMORY;
    } catch (...) {
        tenon::set_last_error("unexpected frame begin failure");
        return TENON_ERROR_INTERNAL;
    }
}

extern "C" TenonResult tenon_renderer_end_frame(TenonRenderer* renderer)
{
    if (renderer == nullptr) {
        tenon::set_last_error("null renderer");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    if (renderer->mortis != nullptr) {
        tenon::set_last_error(
            "renderer has Mortis attached; use tenon_mortis_trace");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    if (!renderer->frame_open) {
        tenon::set_last_error("no frame is open");
        return TENON_ERROR_INVALID_ARGUMENT;
    }

    try {
        std::string error;
        VkResult present = VK_SUCCESS;
        if (!renderer->frame.end(renderer->context, renderer->swapchain,
                                 renderer->image_index, &present, error)) {
            renderer->frame_open = false;
            tenon::set_last_error(error.c_str());
            return TENON_ERROR_VULKAN;
        }
        renderer->frame_open = false;

        if (present == VK_ERROR_OUT_OF_DATE_KHR ||
            present == VK_SUBOPTIMAL_KHR) {
            if (!recreateSwapchainInternal(renderer, error)) {
                tenon::set_last_error(error.c_str());
                return TENON_ERROR_VULKAN;
            }
            return TENON_OK;
        }
        if (present != VK_SUCCESS) {
            tenon::set_last_error(
                vk_error("vkQueuePresentKHR failed", present).c_str());
            return TENON_ERROR_VULKAN;
        }
        return TENON_OK;
    } catch (const std::bad_alloc&) {
        tenon::set_last_error("out of memory ending frame");
        return TENON_ERROR_OUT_OF_MEMORY;
    } catch (...) {
        tenon::set_last_error("unexpected frame end failure");
        return TENON_ERROR_INTERNAL;
    }
}

extern "C" TenonResult tenon_renderer_wait_idle(TenonRenderer* renderer)
{
    if (renderer == nullptr ||
        renderer->context.device() == VK_NULL_HANDLE) {
        tenon::set_last_error("renderer has no Vulkan device");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    try {
        VkResult result = vkDeviceWaitIdle(renderer->context.device());
        if (result != VK_SUCCESS) {
            tenon::set_last_error(
                vk_error("vkDeviceWaitIdle failed", result).c_str());
            return TENON_ERROR_VULKAN;
        }
        return TENON_OK;
    } catch (const std::bad_alloc&) {
        tenon::set_last_error("out of memory waiting for the device");
        return TENON_ERROR_OUT_OF_MEMORY;
    } catch (...) {
        tenon::set_last_error("unexpected device wait failure");
        return TENON_ERROR_INTERNAL;
    }
}

namespace tenon {
bool recreateRendererSwapchain(TenonRenderer* renderer, std::string& error)
{
    return recreateSwapchainInternal(renderer, error);
}
} // namespace tenon
