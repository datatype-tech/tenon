#include "core/EngineRuntime.h"

#include <algorithm>
#include <cstring>
#include <memory>
#include <new>

#include "core/ErrorState.h"
#include "platform/PlatformEvents.h"
#include "platform/WindowHost.h"

namespace tenon {
namespace {

bool add_pointer(TenonEngine* engine, TenonWindow* window) noexcept
{
    try {
        engine->windows.push_back(window);
        return true;
    } catch (...) {
        return false;
    }
}

bool add_pointer(TenonEngine* engine, TenonRenderer* renderer) noexcept
{
    try {
        engine->renderers.push_back(renderer);
        return true;
    } catch (...) {
        return false;
    }
}

} // namespace

bool engine_add_window(TenonEngine* engine, TenonWindow* window) noexcept
{
    return engine != nullptr && window != nullptr && add_pointer(engine, window);
}

void engine_remove_window(TenonEngine* engine, TenonWindow* window) noexcept
{
    if (engine == nullptr || window == nullptr) {
        return;
    }
    auto& list = engine->windows;
    list.erase(std::remove(list.begin(), list.end(), window), list.end());
}

bool engine_add_renderer(TenonEngine* engine, TenonRenderer* renderer) noexcept
{
    return engine != nullptr && renderer != nullptr &&
           add_pointer(engine, renderer);
}

void engine_remove_renderer(TenonEngine* engine,
                            TenonRenderer* renderer) noexcept
{
    if (engine == nullptr || renderer == nullptr) {
        return;
    }
    auto& list = engine->renderers;
    list.erase(std::remove(list.begin(), list.end(), renderer), list.end());
}

TenonWindow* engine_find_window(TenonEngine* engine, uint32_t id) noexcept
{
    if (engine == nullptr) {
        return nullptr;
    }
    for (TenonWindow* window : engine->windows) {
        if (window != nullptr && window->backend &&
            window->backend->id() == id) {
            return window;
        }
    }
    return nullptr;
}

} // namespace tenon

extern "C" TenonEngine* tenon_engine_create(const TenonEngineDesc* desc)
{
    if (desc == nullptr || desc->struct_size != sizeof(TenonEngineDesc)) {
        tenon::set_last_error("invalid engine descriptor");
        return nullptr;
    }
    if (desc->api_version != 0 && desc->api_version != TENON_API_VERSION) {
        tenon::set_last_error("unsupported API version");
        return nullptr;
    }

    try {
        std::unique_ptr<TenonEngine> engine(
            new (std::nothrow) TenonEngine);
        if (!engine) {
            tenon::set_last_error("out of memory");
            return nullptr;
        }
        engine->desc = *desc;
        engine->application_name =
            desc->application_name != nullptr ? desc->application_name : "Tenon";
        engine->desc.application_name = engine->application_name.c_str();
        engine->desc.api_version = TENON_API_VERSION;
        return engine.release();
    } catch (...) {
        tenon::set_last_error("out of memory");
        return nullptr;
    }
}

extern "C" void tenon_engine_destroy(TenonEngine* engine)
{
    if (engine == nullptr) {
        return;
    }
    if (engine->initialized) {
        tenon_engine_shutdown(engine);
    }
    delete engine;
}

extern "C" TenonResult tenon_engine_initialize(TenonEngine* engine)
{
    if (engine == nullptr) {
        tenon::set_last_error("null engine");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    if (engine->initialized) {
        return TENON_OK;
    }

    try {
        std::string error;
        if (!tenon::platform::initialize(error)) {
            tenon::set_last_error(error.c_str());
            return TENON_ERROR_PLATFORM;
        }
        engine->initialized = true;
        engine->quit_requested = false;
        return TENON_OK;
    } catch (...) {
        tenon::set_last_error("out of memory");
        return TENON_ERROR_OUT_OF_MEMORY;
    }
}

extern "C" void tenon_engine_shutdown(TenonEngine* engine)
{
    if (engine == nullptr) {
        return;
    }
    while (!engine->renderers.empty()) {
        tenon_renderer_destroy(engine->renderers.back());
    }
    while (!engine->windows.empty()) {
        tenon_window_destroy(engine->windows.back());
    }
    if (engine->initialized) {
        tenon::platform::shutdown();
    }
    engine->initialized = false;
    engine->quit_requested = false;
}

extern "C" TenonResult tenon_engine_poll_event(TenonEngine* engine,
                                               TenonEvent* out_event)
{
    if (engine == nullptr || out_event == nullptr ||
        out_event->struct_size != sizeof(TenonEvent)) {
        tenon::set_last_error("invalid event output");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    if (!engine->initialized) {
        tenon::set_last_error("engine is not initialized");
        return TENON_ERROR_NOT_INITIALIZED;
    }

    const uint32_t event_size = out_event->struct_size;
    std::memset(out_event, 0, event_size);
    out_event->struct_size = event_size;
    out_event->type = TENON_EVENT_NONE;

    try {
        tenon::platform::Event event;
        bool has_event = false;
        std::string error;
        if (!tenon::platform::poll_event(&event, &has_event, error)) {
            tenon::set_last_error(error.c_str());
            return TENON_ERROR_PLATFORM;
        }
        if (!has_event) {
            return TENON_OK;
        }

        switch (event.type) {
        case tenon::platform::EventType::Quit:
            engine->quit_requested = true;
            out_event->type = TENON_EVENT_QUIT;
            return TENON_OK;
        case tenon::platform::EventType::WindowClose: {
            TenonWindow* window = tenon::engine_find_window(engine, event.window_id);
            if (window == nullptr) {
                return TENON_OK;
            }
            window->close_requested = true;
            out_event->type = TENON_EVENT_WINDOW_CLOSE;
            out_event->window = window;
            return TENON_OK;
        }
        case tenon::platform::EventType::WindowResize: {
            TenonWindow* window = tenon::engine_find_window(engine, event.window_id);
            if (window == nullptr || !window->backend) {
                return TENON_OK;
            }
            int width = 0;
            int height = 0;
            window->backend->get_size(width, height);
            out_event->type = TENON_EVENT_WINDOW_RESIZED;
            out_event->window = window;
            out_event->width = width;
            out_event->height = height;
            return TENON_OK;
        }
        case tenon::platform::EventType::KeyDown:
        case tenon::platform::EventType::KeyUp: {
            TenonWindow* window = tenon::engine_find_window(engine, event.window_id);
            out_event->type = event.type == tenon::platform::EventType::KeyDown
                                  ? TENON_EVENT_KEY_DOWN
                                  : TENON_EVENT_KEY_UP;
            out_event->window = window;
            out_event->key = event.key;
            out_event->pressed =
                event.type == tenon::platform::EventType::KeyDown;
            out_event->modifiers = event.modifiers;
            return TENON_OK;
        }
        case tenon::platform::EventType::MouseMove: {
            out_event->type = TENON_EVENT_MOUSE_MOVE;
            out_event->window =
                tenon::engine_find_window(engine, event.window_id);
            out_event->mouse_x = event.mouse_x;
            out_event->mouse_y = event.mouse_y;
            out_event->mouse_delta_x = event.mouse_delta_x;
            out_event->mouse_delta_y = event.mouse_delta_y;
            return TENON_OK;
        }
        case tenon::platform::EventType::MouseButtonDown:
        case tenon::platform::EventType::MouseButtonUp: {
            out_event->type =
                event.type == tenon::platform::EventType::MouseButtonDown
                    ? TENON_EVENT_MOUSE_BUTTON_DOWN
                    : TENON_EVENT_MOUSE_BUTTON_UP;
            out_event->window =
                tenon::engine_find_window(engine, event.window_id);
            out_event->button = event.button;
            out_event->pressed =
                event.type == tenon::platform::EventType::MouseButtonDown;
            out_event->mouse_x = event.mouse_x;
            out_event->mouse_y = event.mouse_y;
            return TENON_OK;
        }
        case tenon::platform::EventType::WindowFocusGained:
        case tenon::platform::EventType::WindowFocusLost: {
            out_event->type =
                event.type == tenon::platform::EventType::WindowFocusGained
                    ? TENON_EVENT_WINDOW_FOCUS_GAINED
                    : TENON_EVENT_WINDOW_FOCUS_LOST;
            out_event->window =
                tenon::engine_find_window(engine, event.window_id);
            return TENON_OK;
        }
        case tenon::platform::EventType::None:
            break;
        }
        return TENON_OK;
    } catch (const std::bad_alloc&) {
        tenon::set_last_error("out of memory polling events");
        return TENON_ERROR_OUT_OF_MEMORY;
    } catch (...) {
        tenon::set_last_error("unexpected event polling failure");
        return TENON_ERROR_INTERNAL;
    }
}

extern "C" int tenon_engine_should_close(const TenonEngine* engine)
{
    return engine == nullptr || engine->quit_requested;
}
