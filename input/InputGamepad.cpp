#include "input/InputGamepad.h"

#include <SDL3/SDL_gamepad.h>
#include <SDL3/SDL_init.h>
#include <SDL3/SDL_joystick.h>

#include <cmath>
#include <new>

namespace tenon::input {
namespace {

SDL_GamepadButton mapButton(TenonGamepadButton button)
{
    switch (button) {
    case TENON_GAMEPAD_BUTTON_SOUTH:
        return SDL_GAMEPAD_BUTTON_SOUTH;
    case TENON_GAMEPAD_BUTTON_EAST:
        return SDL_GAMEPAD_BUTTON_EAST;
    case TENON_GAMEPAD_BUTTON_WEST:
        return SDL_GAMEPAD_BUTTON_WEST;
    case TENON_GAMEPAD_BUTTON_NORTH:
        return SDL_GAMEPAD_BUTTON_NORTH;
    case TENON_GAMEPAD_BUTTON_BACK:
        return SDL_GAMEPAD_BUTTON_BACK;
    case TENON_GAMEPAD_BUTTON_GUIDE:
        return SDL_GAMEPAD_BUTTON_GUIDE;
    case TENON_GAMEPAD_BUTTON_START:
        return SDL_GAMEPAD_BUTTON_START;
    case TENON_GAMEPAD_BUTTON_LEFT_STICK:
        return SDL_GAMEPAD_BUTTON_LEFT_STICK;
    case TENON_GAMEPAD_BUTTON_RIGHT_STICK:
        return SDL_GAMEPAD_BUTTON_RIGHT_STICK;
    case TENON_GAMEPAD_BUTTON_LEFT_SHOULDER:
        return SDL_GAMEPAD_BUTTON_LEFT_SHOULDER;
    case TENON_GAMEPAD_BUTTON_RIGHT_SHOULDER:
        return SDL_GAMEPAD_BUTTON_RIGHT_SHOULDER;
    case TENON_GAMEPAD_BUTTON_DPAD_UP:
        return SDL_GAMEPAD_BUTTON_DPAD_UP;
    case TENON_GAMEPAD_BUTTON_DPAD_DOWN:
        return SDL_GAMEPAD_BUTTON_DPAD_DOWN;
    case TENON_GAMEPAD_BUTTON_DPAD_LEFT:
        return SDL_GAMEPAD_BUTTON_DPAD_LEFT;
    case TENON_GAMEPAD_BUTTON_DPAD_RIGHT:
        return SDL_GAMEPAD_BUTTON_DPAD_RIGHT;
    default:
        return SDL_GAMEPAD_BUTTON_INVALID;
    }
}

SDL_GamepadAxis mapAxis(TenonGamepadAxis axis)
{
    switch (axis) {
    case TENON_GAMEPAD_AXIS_LEFT_X:
        return SDL_GAMEPAD_AXIS_LEFTX;
    case TENON_GAMEPAD_AXIS_LEFT_Y:
        return SDL_GAMEPAD_AXIS_LEFTY;
    case TENON_GAMEPAD_AXIS_RIGHT_X:
        return SDL_GAMEPAD_AXIS_RIGHTX;
    case TENON_GAMEPAD_AXIS_RIGHT_Y:
        return SDL_GAMEPAD_AXIS_RIGHTY;
    case TENON_GAMEPAD_AXIS_LEFT_TRIGGER:
        return SDL_GAMEPAD_AXIS_LEFT_TRIGGER;
    case TENON_GAMEPAD_AXIS_RIGHT_TRIGGER:
        return SDL_GAMEPAD_AXIS_RIGHT_TRIGGER;
    default:
        return SDL_GAMEPAD_AXIS_INVALID;
    }
}

float normalizeAxis(Sint16 value)
{
    return value < 0 ? static_cast<float>(value) / 32768.0f
                     : static_cast<float>(value) / 32767.0f;
}

} // namespace

std::unique_ptr<GamepadPoller> GamepadPoller::create()
{
    if ((SDL_WasInit(SDL_INIT_GAMEPAD) & SDL_INIT_GAMEPAD) == 0) {
        return nullptr;
    }
    std::unique_ptr<GamepadPoller> poller(new (std::nothrow) GamepadPoller);
    if (poller) {
        poller->openFirstAvailable();
    }
    return poller;
}

GamepadPoller::~GamepadPoller()
{
    close();
}

void GamepadPoller::openFirstAvailable() noexcept
{
    int count = 0;
    SDL_JoystickID* ids = SDL_GetGamepads(&count);
    if (ids == nullptr || count == 0) {
        SDL_free(ids);
        close();
        return;
    }
    if (gamepad_ != nullptr && instance_id_ == ids[0]) {
        SDL_free(ids);
        return;
    }
    close();
    gamepad_ = SDL_OpenGamepad(ids[0]);
    instance_id_ = gamepad_ != nullptr ? ids[0] : 0;
    SDL_free(ids);
}

void GamepadPoller::close() noexcept
{
    if (gamepad_ != nullptr) {
        SDL_CloseGamepad(static_cast<SDL_Gamepad*>(gamepad_));
    }
    gamepad_ = nullptr;
    instance_id_ = 0;
}

bool GamepadPoller::rumble(float low, float high,
                           uint32_t duration_ms) noexcept
{
    if (gamepad_ == nullptr) {
        return false;
    }
    const auto to_u16 = [](float value) {
        float clamped = std::isfinite(value) ? value : 0.0f;
        clamped = clamped < 0.0f ? 0.0f : (clamped > 1.0f ? 1.0f : clamped);
        return static_cast<Uint16>(clamped * 65535.0f);
    };
    return SDL_RumbleGamepad(static_cast<SDL_Gamepad*>(gamepad_), to_u16(low),
                             to_u16(high), duration_ms);
}

void GamepadPoller::poll(GamepadState& state) noexcept
{
    if (gamepad_ == nullptr) {
        openFirstAvailable();
    }
    SDL_UpdateGamepads();
    state = {};
    if (gamepad_ == nullptr) {
        return;
    }
    SDL_Gamepad* pad = static_cast<SDL_Gamepad*>(gamepad_);
    state.connected = true;
    for (uint32_t value = TENON_GAMEPAD_BUTTON_SOUTH;
         value <= TENON_GAMEPAD_BUTTON_DPAD_RIGHT; ++value) {
        const auto button = static_cast<TenonGamepadButton>(value);
        const SDL_GamepadButton mapped = mapButton(button);
        if (mapped != SDL_GAMEPAD_BUTTON_INVALID &&
            SDL_GetGamepadButton(pad, mapped)) {
            state.buttons[value] = true;
        }
    }
    for (uint32_t value = TENON_GAMEPAD_AXIS_LEFT_X;
         value <= TENON_GAMEPAD_AXIS_RIGHT_TRIGGER; ++value) {
        const auto axis = static_cast<TenonGamepadAxis>(value);
        const SDL_GamepadAxis mapped = mapAxis(axis);
        if (mapped != SDL_GAMEPAD_AXIS_INVALID) {
            state.axes[value] =
                normalizeAxis(SDL_GetGamepadAxis(pad, mapped));
        }
    }
}

} // namespace tenon::input
