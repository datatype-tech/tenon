#include "platform/WindowHost.h"

#include <memory>
#include <new>
#include <string>

#include "core/EngineRuntime.h"
#include "core/ErrorState.h"

namespace {

bool valid_window_desc(const TenonWindowDesc* desc)
{
    return desc != nullptr && desc->struct_size == sizeof(TenonWindowDesc) &&
           desc->title != nullptr && desc->width > 0 && desc->height > 0;
}

} // namespace

extern "C" TenonWindow* tenon_window_create(TenonEngine* engine,
                                            const TenonWindowDesc* desc)
{
    if (engine == nullptr || !engine->initialized) {
        tenon::set_last_error("engine is not initialized");
        return nullptr;
    }
    if (!valid_window_desc(desc)) {
        tenon::set_last_error("invalid window descriptor");
        return nullptr;
    }

    try {
        std::unique_ptr<TenonWindow> window(
            new (std::nothrow) TenonWindow);
        if (!window) {
            tenon::set_last_error("out of memory");
            return nullptr;
        }
        window->engine = engine;
        window->backend = tenon::create_sdl3_window_backend();
        if (!window->backend) {
            tenon::set_last_error("out of memory");
            return nullptr;
        }
        std::string error;
        if (!window->backend->create(*desc, error)) {
            tenon::set_last_error(error.c_str());
            return nullptr;
        }
        if (!tenon::engine_add_window(engine, window.get())) {
            tenon::set_last_error("failed to register window");
            return nullptr;
        }
        return window.release();
    } catch (const std::bad_alloc&) {
        tenon::set_last_error("out of memory creating window");
    } catch (...) {
        tenon::set_last_error("unexpected window creation failure");
    }
    return nullptr;
}

extern "C" void tenon_window_destroy(TenonWindow* window)
{
    if (window == nullptr) {
        return;
    }
    if (window->engine != nullptr) {
        tenon::engine_remove_window(window->engine, window);
    }
    delete window;
}

extern "C" int tenon_window_should_close(const TenonWindow* window)
{
    return window == nullptr || window->close_requested;
}

extern "C" void tenon_window_request_close(TenonWindow* window)
{
    if (window != nullptr) {
        window->close_requested = true;
    }
}

extern "C" void tenon_window_get_size(const TenonWindow* window, int* width,
                                      int* height)
{
    int w = 0;
    int h = 0;
    if (window != nullptr && window->backend) {
        window->backend->get_size(w, h);
    }
    if (width != nullptr) {
        *width = w;
    }
    if (height != nullptr) {
        *height = h;
    }
}

extern "C" void tenon_window_set_title(TenonWindow* window, const char* title)
{
    if (window != nullptr && window->backend != nullptr && title != nullptr) {
        window->backend->set_title(title);
    }
}

extern "C" void tenon_window_set_relative_mouse(TenonWindow* window,
                                               int enabled)
{
    if (window != nullptr && window->backend != nullptr) {
        window->backend->set_relative_mouse(enabled != 0);
    }
}

extern "C" int tenon_window_has_focus(const TenonWindow* window)
{
    return window != nullptr && window->backend != nullptr &&
           window->backend->has_focus();
}

extern "C" void tenon_window_set_size(TenonWindow* window, int width,
                                      int height)
{
    if (window != nullptr && window->backend != nullptr) {
        window->backend->set_size(width, height);
    }
}
