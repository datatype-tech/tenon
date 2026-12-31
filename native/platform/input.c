#include "text_sdl.h"
#include "feedback_sdl.h"
#include "../platform.h"
#include "input.h"
#include "capture.h"
#include <string.h>

enum { HELD = 1, PRESSED = 2, RELEASED = 4, MOUSE_CODES = 9 };
static SDL_Gamepad* pad;
int32_t tenon_platform_rumble(int32_t low, int32_t high, int32_t ms) {
    return feedback_send(pad, low, high, ms);
}
static uint8_t keys[SDL_SCANCODE_COUNT], mouse[MOUSE_CODES], buttons[SDL_GAMEPAD_BUTTON_COUNT];
static float axes[8];
static int32_t device;

static int pad_device(void) {
    SDL_GamepadType type = SDL_GetGamepadType(pad);
    return type == SDL_GAMEPAD_TYPE_PS3 || type == SDL_GAMEPAD_TYPE_PS4 ||
                   type == SDL_GAMEPAD_TYPE_PS5
               ? 3
               : 4;
}
int32_t tenon_platform_device(void) {
    return device;
}

void input_connect(void) {
    if (pad)
        return;
    int count = 0;
    SDL_JoystickID* ids = SDL_GetGamepads(&count);
    if (!ids)
        return;
    for (int i = 0; i < count && !pad; ++i)
        pad = SDL_OpenGamepad(ids[i]);
    SDL_free(ids);
}

void input_reset(void) {
    clear_view();
    feedback_send(pad, 0, 0, 0);
    if (pad)
        SDL_CloseGamepad(pad);
    pad = NULL;
    feedback_focus(NULL, true);
    memset(keys, 0, sizeof(keys));
    memset(mouse, 0, sizeof(mouse));
    memset(buttons, 0, sizeof(buttons));
    memset(axes, 0, sizeof(axes));
    device = 0;
}

static void transition(uint8_t* state, bool down) {
    if (down && !(*state & HELD))
        *state |= HELD | PRESSED;
    if (!down && (*state & HELD))
        *state = (*state & ~HELD) | RELEASED;
}

static void release(uint8_t* data, size_t size) {
    for (size_t i = 0; i < size; ++i)
        transition(data + i, false);
}

int32_t tenon_platform_poll(void) {
    if (!window_active() || !window_prepare_input())
        return -1;
    for (size_t i = 0; i < sizeof(keys); ++i)
        keys[i] &= HELD;
    for (size_t i = 0; i < sizeof(mouse); ++i)
        mouse[i] &= HELD;
    for (size_t i = 0; i < sizeof(buttons); ++i)
        buttons[i] &= HELD;
    for (int i = 2; i < 6; ++i)
        axes[i] = 0;
    if (text_active())
        release(keys, sizeof(keys));
    view_frame();
    SDL_Event event;
    bool active = true;
    while (SDL_PollEvent(&event)) {
        if (text_event(&event) || view_event(&event))
            continue;
        switch (event.type) {
        case SDL_EVENT_WINDOW_EXPOSED:
        case SDL_EVENT_WINDOW_PIXEL_SIZE_CHANGED:
            if (!window_refresh(false))
                return -1;
            break;
        case SDL_EVENT_QUIT:
        case SDL_EVENT_WINDOW_CLOSE_REQUESTED:
            active = false;
            break;
        case SDL_EVENT_WINDOW_FOCUS_GAINED:
            feedback_focus(pad, true);
            break;
        case SDL_EVENT_WINDOW_FOCUS_LOST:
            feedback_focus(pad, false);
            release(keys, sizeof(keys));
            release(mouse, sizeof(mouse));
            release(buttons, sizeof(buttons));
            axes[0] = axes[1] = -1;
            break;
        case SDL_EVENT_KEY_DOWN:
        case SDL_EVENT_KEY_UP:
            if (event.key.down)
                device = 0;
            if (!event.key.repeat && (unsigned)event.key.scancode < SDL_SCANCODE_COUNT)
                transition(keys + event.key.scancode, event.key.down);
            break;
        case SDL_EVENT_MOUSE_BUTTON_DOWN:
        case SDL_EVENT_MOUSE_BUTTON_UP:
            if (event.button.down) {
                device = event.button.which == SDL_TOUCH_MOUSEID ? 1 : 2;
                if (event.button.button == SDL_BUTTON_LEFT) {
                    axes[6] = event.button.x;
                    axes[7] = event.button.y;
                }
            }
            axes[0] = event.button.x;
            axes[1] = event.button.y;
            if (event.button.button < MOUSE_CODES)
                transition(mouse + event.button.button, event.button.down);
            break;
        case SDL_EVENT_MOUSE_MOTION:
            axes[0] = event.motion.x;
            axes[1] = event.motion.y;
            axes[2] += event.motion.xrel;
            axes[3] += event.motion.yrel;
            break;
        case SDL_EVENT_MOUSE_WHEEL: {
            device = 2;
            float sign = event.wheel.direction == SDL_MOUSEWHEEL_FLIPPED ? -1 : 1;
            axes[4] += sign * event.wheel.x;
            axes[5] += sign * event.wheel.y;
            break;
        }
        case SDL_EVENT_GAMEPAD_ADDED:
            input_connect();
            break;
        case SDL_EVENT_GAMEPAD_REMOVED:
            if (pad && event.gdevice.which == SDL_GetGamepadID(pad)) {
                feedback_send(pad, 0, 0, 0);
                SDL_CloseGamepad(pad);
                pad = NULL;
                if (device >= 3)
                    device = 0;
                release(buttons, sizeof(buttons));
                input_connect();
            }
            break;
        case SDL_EVENT_GAMEPAD_BUTTON_DOWN:
        case SDL_EVENT_GAMEPAD_BUTTON_UP:
            if (pad && event.gbutton.which == SDL_GetGamepadID(pad) &&
                event.gbutton.button < SDL_GAMEPAD_BUTTON_COUNT) {
                if (event.gbutton.down)
                    device = pad_device();
                transition(buttons + event.gbutton.button, event.gbutton.down);
            }
            break;
        case SDL_EVENT_GAMEPAD_AXIS_MOTION:
            if (pad && event.gaxis.which == SDL_GetGamepadID(pad) &&
                (event.gaxis.value > 6553 || event.gaxis.value < -6553))
                device = pad_device();
            break;
        }
    }
    return active;
}

int32_t tenon_platform_scancode(const char* name) {
    return name ? (int32_t)SDL_GetScancodeFromName(name) : 0;
}

int32_t tenon_platform_button(int32_t device, int32_t code) {
    if (device == 0 && (unsigned)code < sizeof(keys))
        return keys[code];
    if (device == 1 && (unsigned)code < sizeof(mouse))
        return mouse[code];
    if (device == 2 && (unsigned)code < sizeof(buttons))
        return buttons[code];
    return 0;
}

double tenon_platform_axis(int32_t device, int32_t code) {
    if (device == 1 && (code == 8 || code == 9))
        return code == 8 ? view.dx : view.dy;
    if (device == 1 && (unsigned)code < 8)
        return axes[code];
    if (device == 2 && pad && (unsigned)code < SDL_GAMEPAD_AXIS_COUNT) {
        int v = SDL_GetGamepadAxis(pad, (SDL_GamepadAxis)code);
        return v / (v < 0 ? 32768.0 : 32767.0);
    }
    return 0;
}
