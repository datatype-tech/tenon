#include "platform/PlatformEvents.h"

#include <SDL3/SDL_error.h>
#include <SDL3/SDL_events.h>
#include <SDL3/SDL_init.h>

namespace tenon::platform {
namespace {

TenonKey mapKey(SDL_Scancode scancode)
{
    switch (scancode) {
    case SDL_SCANCODE_ESCAPE:
        return TENON_KEY_ESCAPE;
    case SDL_SCANCODE_SPACE:
        return TENON_KEY_SPACE;
    case SDL_SCANCODE_W:
        return TENON_KEY_W;
    case SDL_SCANCODE_A:
        return TENON_KEY_A;
    case SDL_SCANCODE_S:
        return TENON_KEY_S;
    case SDL_SCANCODE_D:
        return TENON_KEY_D;
    case SDL_SCANCODE_E:
        return TENON_KEY_E;
    case SDL_SCANCODE_Q:
        return TENON_KEY_Q;
    case SDL_SCANCODE_R:
        return TENON_KEY_R;
    case SDL_SCANCODE_F:
        return TENON_KEY_F;
    case SDL_SCANCODE_LEFT:
        return TENON_KEY_LEFT;
    case SDL_SCANCODE_RIGHT:
        return TENON_KEY_RIGHT;
    case SDL_SCANCODE_UP:
        return TENON_KEY_UP;
    case SDL_SCANCODE_DOWN:
        return TENON_KEY_DOWN;
    case SDL_SCANCODE_LSHIFT:
        return TENON_KEY_LEFT_SHIFT;
    case SDL_SCANCODE_LCTRL:
        return TENON_KEY_LEFT_CONTROL;
    case SDL_SCANCODE_TAB:
        return TENON_KEY_TAB;
    case SDL_SCANCODE_RETURN:
    case SDL_SCANCODE_KP_ENTER:
        return TENON_KEY_ENTER;
    case SDL_SCANCODE_1:
        return TENON_KEY_DIGIT_1;
    case SDL_SCANCODE_2:
        return TENON_KEY_DIGIT_2;
    case SDL_SCANCODE_3:
        return TENON_KEY_DIGIT_3;
    case SDL_SCANCODE_4:
        return TENON_KEY_DIGIT_4;
    default:
        return TENON_KEY_UNKNOWN;
    }
}

uint32_t mapModifiers(SDL_Keymod modifiers)
{
    uint32_t result = 0;
    if ((modifiers & SDL_KMOD_SHIFT) != 0) {
        result |= 1u;
    }
    if ((modifiers & SDL_KMOD_CTRL) != 0) {
        result |= 2u;
    }
    if ((modifiers & SDL_KMOD_ALT) != 0) {
        result |= 4u;
    }
    if ((modifiers & SDL_KMOD_GUI) != 0) {
        result |= 8u;
    }
    return result;
}

TenonMouseButton mapButton(uint8_t button)
{
    if (button == SDL_BUTTON_MIDDLE) {
        return TENON_MOUSE_BUTTON_MIDDLE;
    }
    if (button == SDL_BUTTON_RIGHT) {
        return TENON_MOUSE_BUTTON_RIGHT;
    }
    return TENON_MOUSE_BUTTON_LEFT;
}

} // namespace

bool initialize(std::string& error)
{
    if (!SDL_Init(SDL_INIT_VIDEO | SDL_INIT_EVENTS)) {
        error = SDL_GetError();
        return false;
    }
    /* Gamepads are optional: a headless session or a platform without
     * joystick support must still be able to create windows. */
    SDL_InitSubSystem(SDL_INIT_GAMEPAD);
    return true;
}

void shutdown() noexcept
{
    SDL_Quit();
}

bool poll_event(Event* event, bool* has_event, std::string& error)
{
    if (event == nullptr || has_event == nullptr) {
        error = "null event pointer";
        return false;
    }
    *has_event = false;
    *event = {};

    SDL_Event sdl_event;
    while (SDL_PollEvent(&sdl_event)) {
        switch (sdl_event.type) {
        case SDL_EVENT_QUIT:
            event->type = EventType::Quit;
            *has_event = true;
            return true;
        case SDL_EVENT_WINDOW_CLOSE_REQUESTED:
            event->type = EventType::WindowClose;
            event->window_id = sdl_event.window.windowID;
            *has_event = true;
            return true;
        case SDL_EVENT_WINDOW_RESIZED:
        case SDL_EVENT_WINDOW_PIXEL_SIZE_CHANGED:
        case SDL_EVENT_WINDOW_DISPLAY_SCALE_CHANGED:
            event->type = EventType::WindowResize;
            event->window_id = sdl_event.window.windowID;
            *has_event = true;
            return true;
        case SDL_EVENT_WINDOW_FOCUS_GAINED:
        case SDL_EVENT_WINDOW_FOCUS_LOST:
            event->type = sdl_event.type == SDL_EVENT_WINDOW_FOCUS_GAINED
                              ? EventType::WindowFocusGained
                              : EventType::WindowFocusLost;
            event->window_id = sdl_event.window.windowID;
            *has_event = true;
            return true;
        case SDL_EVENT_KEY_DOWN:
        case SDL_EVENT_KEY_UP:
            event->type = sdl_event.type == SDL_EVENT_KEY_DOWN
                              ? EventType::KeyDown
                              : EventType::KeyUp;
            event->window_id = sdl_event.key.windowID;
            event->key = mapKey(sdl_event.key.scancode);
            event->modifiers = mapModifiers(sdl_event.key.mod);
            *has_event = true;
            return true;
        case SDL_EVENT_MOUSE_MOTION:
            event->type = EventType::MouseMove;
            event->window_id = sdl_event.motion.windowID;
            event->mouse_x = sdl_event.motion.x;
            event->mouse_y = sdl_event.motion.y;
            event->mouse_delta_x = sdl_event.motion.xrel;
            event->mouse_delta_y = sdl_event.motion.yrel;
            *has_event = true;
            return true;
        case SDL_EVENT_MOUSE_BUTTON_DOWN:
        case SDL_EVENT_MOUSE_BUTTON_UP:
            event->type = sdl_event.type == SDL_EVENT_MOUSE_BUTTON_DOWN
                              ? EventType::MouseButtonDown
                              : EventType::MouseButtonUp;
            event->window_id = sdl_event.button.windowID;
            event->button = mapButton(sdl_event.button.button);
            event->mouse_x = sdl_event.button.x;
            event->mouse_y = sdl_event.button.y;
            *has_event = true;
            return true;
        default:
            break;
        }
    }
    return true;
}

} // namespace tenon::platform
