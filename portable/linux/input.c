#include "text_sdl.h"
#include "feedback_sdl.h"
#include "desktop.h"
#include "relative_sdl.h"
#include "photo.h"
#include <SDL3/SDL.h>
#include "keys.h"

static SDL_Gamepad* pad;
int32_t tenon_platform_rumble(int32_t low, int32_t high, int32_t ms) {
    return feedback_send(pad, low, high, ms);
}
SDL_Window* port_window(void);
void port_close_pad(void) {
    feedback_send(pad, 0, 0, 0);
    if (pad)
        SDL_CloseGamepad(pad);
    if (input.device >= 3)
        input.device = 0;
    input.controller = 0;
    pad = NULL;
}
static int controller(void) {
    input.move = input.aim = input.forward = input.turn = 0;
    if (!pad || !SDL_GetKeyboardFocus())
        return 0;
    int x = SDL_GetGamepadAxis(pad, SDL_GAMEPAD_AXIS_LEFTX);
    int y = SDL_GetGamepadAxis(pad, SDL_GAMEPAD_AXIS_LEFTY);
    int mask = 0;
    input.move = x;
    if (input.dual) {
        input.forward = -y;
        input.turn = SDL_GetGamepadAxis(pad, SDL_GAMEPAD_AXIS_RIGHTX);
    }
    input.aim = -SDL_GetGamepadAxis(pad, SDL_GAMEPAD_AXIS_RIGHTY);
    if (x < -15000)
        mask |= SLIDE_LEFT;
    if (x > 15000)
        mask |= SLIDE_RIGHT;
    if (SDL_GetGamepadButton(pad, SDL_GAMEPAD_BUTTON_DPAD_LEFT))
        mask |= LEFT_KEY;
    if (SDL_GetGamepadButton(pad, SDL_GAMEPAD_BUTTON_DPAD_RIGHT))
        mask |= RIGHT_KEY;
    if (SDL_GetGamepadButton(pad, SDL_GAMEPAD_BUTTON_DPAD_UP))
        mask |= UP_KEY | (input.orbit ? AIM_UP : 0);
    if (SDL_GetGamepadButton(pad, SDL_GAMEPAD_BUTTON_DPAD_DOWN))
        mask |= DOWN_KEY | (input.orbit ? AIM_DOWN : 0);
    if (y < -9400)
        mask |= UP_KEY;
    if (y > 9400)
        mask |= DOWN_KEY;
    static const SDL_GamepadButton buttons[] = {
        SDL_GAMEPAD_BUTTON_SOUTH,         SDL_GAMEPAD_BUTTON_EAST,
        SDL_GAMEPAD_BUTTON_WEST,          SDL_GAMEPAD_BUTTON_NORTH,
        SDL_GAMEPAD_BUTTON_LEFT_SHOULDER, SDL_GAMEPAD_BUTTON_RIGHT_SHOULDER};
    for (int i = 0; i < 6; ++i)
        if (SDL_GetGamepadButton(pad, buttons[i]))
            mask |= port_face(&input.bindings, i);
    if (SDL_GetGamepadAxis(pad, SDL_GAMEPAD_AXIS_LEFT_TRIGGER) > 6553)
        mask |= port_face(&input.bindings, 6);
    if (SDL_GetGamepadAxis(pad, SDL_GAMEPAD_AXIS_RIGHT_TRIGGER) > 6553)
        mask |= port_face(&input.bindings, 7);
    if (SDL_GetGamepadButton(pad, SDL_GAMEPAD_BUTTON_START))
        mask |= SDL_GetGamepadButton(pad, SDL_GAMEPAD_BUTTON_LEFT_SHOULDER) ? PICTURE_KEY : ACCEPT;
    if (SDL_GetGamepadButton(pad, SDL_GAMEPAD_BUTTON_BACK))
        mask |= SETTINGS;
    if (mask || abs(input.move) > 5242 || abs(input.aim) > 5570 || abs(input.turn) > 5570 ||
        abs(input.forward) > 5570) {
        SDL_GamepadType type = SDL_GetGamepadType(pad);
        input.device = (type == SDL_GAMEPAD_TYPE_PS3 || type == SDL_GAMEPAD_TYPE_PS4 ||
                        type == SDL_GAMEPAD_TYPE_PS5)
                           ? 3
                           : 4;
    }
    return mask;
}
void port_poll(void) {
    SDL_Event e;
    SDL_Window* w = port_window();
    int width = 0, height = 0;
    SDL_GetWindowSize(w, &width, &height);
    Box2 bounds = port_letterbox(width, height);
    bool dual = input.dual && !input.menu && !input.modal && !text_active();
    if (!dual && input.pointer.locked)
        relative_leave(&input.pointer, w);
    while (SDL_PollEvent(&e)) {
        if (text_event(&e) ||
            (input.dual && relative_event(&input.pointer, &e, dual, w, bounds.w, bounds.h)))
            continue;
        switch (e.type) {
        case SDL_EVENT_QUIT:
        case SDL_EVENT_WINDOW_CLOSE_REQUESTED:
            input.running = false;
            break;
        case SDL_EVENT_GAMEPAD_ADDED:
            if (!pad)
                pad = SDL_OpenGamepad(e.gdevice.which);
            break;
        case SDL_EVENT_GAMEPAD_REMOVED:
            if (pad && e.gdevice.which == SDL_GetGamepadID(pad)) {
                port_close_pad();
                int count = 0;
                SDL_JoystickID* ids = SDL_GetGamepads(&count);
                for (int i = 0; ids && i < count && !pad; ++i)
                    pad = SDL_OpenGamepad(ids[i]);
                SDL_free(ids);
            }
            break;
        case SDL_EVENT_KEY_DOWN:
            if (e.key.repeat)
                break;
            input.device = 0;
            if (e.key.scancode >= SDL_SCANCODE_F1 && e.key.scancode <= SDL_SCANCODE_F12)
                input.shortcuts |= port_shortcut(e.key.scancode - SDL_SCANCODE_F1 + 1);
            if (e.key.scancode == SDL_SCANCODE_F11) {
                input.fullscreen = !input.fullscreen;
                SDL_SetWindowFullscreen(w, input.fullscreen);
            }
            if ((unsigned)e.key.scancode < SDL_SCANCODE_COUNT)
                input.edge |= key(e.key.scancode);
            if (e.key.scancode == SDL_SCANCODE_TAB && (e.key.mod & SDL_KMOD_SHIFT))
                input.edge |= REVERSE_TAB;
            break;
        case SDL_EVENT_WINDOW_FOCUS_GAINED:
            feedback_focus(pad, true);
            break;
        case SDL_EVENT_WINDOW_FOCUS_LOST:
            feedback_focus(pad, false);
            input.edge = input.shortcuts = 0;
            input.pointer.cancel = true;
            input.x = input.y = -1;
            if (input.mouse & FIRE)
                input.edge |= RELEASE;
            input.mouse = 0;
            break;
        case SDL_EVENT_MOUSE_WHEEL:
            input.device = 2;
            input.wheel += (e.wheel.direction == SDL_MOUSEWHEEL_FLIPPED ? -1 : 1) *
                           ((e.wheel.y > 0) - (e.wheel.y < 0));
            break;
        case SDL_EVENT_MOUSE_MOTION:
            port_mouse(e.motion.x, e.motion.y, bounds);
            break;
        case SDL_EVENT_MOUSE_BUTTON_DOWN:
        case SDL_EVENT_MOUSE_BUTTON_UP:
            input.device = e.button.which == SDL_TOUCH_MOUSEID ? 1 : 2;
            if (e.button.button == SDL_BUTTON_RIGHT)
                port_button(GUARD, e.type == SDL_EVENT_MOUSE_BUTTON_DOWN);
            if (e.button.button == SDL_BUTTON_LEFT) {
                port_mouse(e.button.x, e.button.y, bounds);
                port_button(FIRE, e.type == SDL_EVENT_MOUSE_BUTTON_DOWN);
                input.edge |= e.type == SDL_EVENT_MOUSE_BUTTON_DOWN ? PRESS : RELEASE;
            }
            break;
        }
    }
    input.held = 0;
    int n = 0;
    const bool* pressed = SDL_GetKeyboardState(&n);
    if (text_active() || !SDL_GetKeyboardFocus())
        n = 0;
    for (int i = 0; i < low(SDL_SCANCODE_COUNT, n); ++i)
        if (pressed[i])
            input.held |= key(i);
    int k = controller();
    if (n > SDL_SCANCODE_Q)
        port_turn_keys(pressed[SDL_SCANCODE_Q], pressed[SDL_SCANCODE_E]);
    input.edge |= k & ~input.controller;
    input.controller = k;
}
