#include "input/InputSystem.h"

#include "input/InputGamepad.h"

extern "C" float tenon_input_action_value(const TenonInput* input,
                                          uint32_t action)
{
    const tenon::input::Action* target =
        tenon::input::actionById(input, action);
    return target != nullptr ? target->value : 0.0f;
}

extern "C" int tenon_input_action_down(const TenonInput* input,
                                       uint32_t action)
{
    const tenon::input::Action* target =
        tenon::input::actionById(input, action);
    return target != nullptr && target->down ? 1 : 0;
}

extern "C" int tenon_input_action_pressed(const TenonInput* input,
                                          uint32_t action)
{
    const tenon::input::Action* target =
        tenon::input::actionById(input, action);
    return target != nullptr && target->pressed ? 1 : 0;
}

extern "C" int tenon_input_action_released(const TenonInput* input,
                                           uint32_t action)
{
    const tenon::input::Action* target =
        tenon::input::actionById(input, action);
    return target != nullptr && target->released ? 1 : 0;
}

extern "C" int tenon_input_key_down(const TenonInput* input, TenonKey key)
{
    return input != nullptr && key > TENON_KEY_UNKNOWN &&
                   static_cast<uint32_t>(key) < tenon::input::kKeyCapacity &&
                   input->keys[static_cast<uint32_t>(key)]
               ? 1
               : 0;
}

extern "C" int tenon_input_mouse_button_down(const TenonInput* input,
                                             TenonMouseButton button)
{
    return input != nullptr && button >= TENON_MOUSE_BUTTON_LEFT &&
                   static_cast<uint32_t>(button) <
                       tenon::input::kMouseButtonCapacity &&
                   input->mouse_buttons[static_cast<uint32_t>(button)]
               ? 1
               : 0;
}

extern "C" void tenon_input_mouse_position(const TenonInput* input, float* x,
                                           float* y)
{
    if (x != nullptr) {
        *x = input != nullptr ? input->mouse_x : 0.0f;
    }
    if (y != nullptr) {
        *y = input != nullptr ? input->mouse_y : 0.0f;
    }
}

extern "C" void tenon_input_mouse_delta(const TenonInput* input, float* x,
                                        float* y)
{
    if (x != nullptr) {
        *x = input != nullptr ? input->mouse_delta_x : 0.0f;
    }
    if (y != nullptr) {
        *y = input != nullptr ? input->mouse_delta_y : 0.0f;
    }
}

extern "C" int tenon_input_gamepad_connected(const TenonInput* input)
{
    return input != nullptr && input->gamepad.connected ? 1 : 0;
}

extern "C" int tenon_input_gamepad_button_down(
    const TenonInput* input, TenonGamepadButton button)
{
    return input != nullptr && input->gamepad.connected &&
                   button >= TENON_GAMEPAD_BUTTON_SOUTH &&
                   static_cast<uint32_t>(button) <
                       tenon::input::kGamepadButtonCapacity &&
                   input->gamepad.buttons[static_cast<uint32_t>(button)]
               ? 1
               : 0;
}

extern "C" float tenon_input_gamepad_axis(const TenonInput* input,
                                          TenonGamepadAxis axis)
{
    return input != nullptr && input->gamepad.connected &&
                   axis >= TENON_GAMEPAD_AXIS_LEFT_X &&
                   static_cast<uint32_t>(axis) <
                       tenon::input::kGamepadAxisCapacity
               ? input->gamepad.axes[static_cast<uint32_t>(axis)]
               : 0.0f;
}

extern "C" int tenon_input_focused(const TenonInput* input)
{
    return input != nullptr && input->focused ? 1 : 0;
}

extern "C" float tenon_input_frame_delta(const TenonInput* input)
{
    return input != nullptr ? input->delta_seconds : 0.0f;
}

extern "C" int tenon_input_set_gamepad_rumble(TenonInput* input, float low,
                                              float high,
                                              uint32_t duration_ms)
{
    if (input == nullptr || !input->gamepad.connected ||
        input->gamepad_poller == nullptr) {
        return 0;
    }
    return input->gamepad_poller->rumble(low, high, duration_ms) ? 1 : 0;
}

extern "C" void tenon_input_stop_gamepad_rumble(TenonInput* input)
{
    if (input != nullptr && input->gamepad_poller != nullptr) {
        input->gamepad_poller->rumble(0.0f, 0.0f, 0);
    }
}
