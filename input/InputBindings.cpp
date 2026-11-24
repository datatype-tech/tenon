#include "input/InputSystem.h"

#include <cmath>

#include "core/ErrorState.h"

namespace tenon::input {
namespace detail {

TenonResult appendBinding(TenonInput* input, uint32_t action,
                          BindingKind kind, uint32_t code, float scale)
{
    Action* target = mutableAction(input, action);
    if (target == nullptr) {
        set_last_error("invalid input action");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    if (target->binding_count >= TENON_INPUT_MAX_BINDINGS) {
        set_last_error("input action binding table is full");
        return TENON_ERROR_UNSUPPORTED;
    }
    if (!std::isfinite(scale) || std::fabs(scale) > 10000.0f) {
        set_last_error("invalid input binding scale");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    ActionBinding& binding = target->bindings[target->binding_count];
    binding.kind = kind;
    binding.code = code;
    binding.scale = scale;
    ++target->binding_count;
    return TENON_OK;
}

} // namespace detail
} // namespace tenon::input

extern "C" TenonResult tenon_input_bind_key(TenonInput* input,
                                            uint32_t action, TenonKey key)
{
    if (key <= TENON_KEY_UNKNOWN ||
        static_cast<uint32_t>(key) >= tenon::input::kKeyCapacity) {
        tenon::set_last_error("invalid input key");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    return tenon::input::detail::appendBinding(
        input, action, tenon::input::BindingKind::Key,
        static_cast<uint32_t>(key), 1.0f);
}

extern "C" TenonResult tenon_input_bind_mouse_button(
    TenonInput* input, uint32_t action, TenonMouseButton button)
{
    if (button < TENON_MOUSE_BUTTON_LEFT ||
        static_cast<uint32_t>(button) >= tenon::input::kMouseButtonCapacity) {
        tenon::set_last_error("invalid mouse button");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    return tenon::input::detail::appendBinding(
        input, action, tenon::input::BindingKind::MouseButton,
        static_cast<uint32_t>(button), 1.0f);
}

extern "C" TenonResult tenon_input_bind_mouse_delta(
    TenonInput* input, uint32_t action, TenonMouseAxis axis, float scale)
{
    if (axis != TENON_MOUSE_AXIS_X && axis != TENON_MOUSE_AXIS_Y) {
        tenon::set_last_error("invalid mouse axis");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    return tenon::input::detail::appendBinding(
        input, action, tenon::input::BindingKind::MouseDelta,
        static_cast<uint32_t>(axis), scale);
}

extern "C" TenonResult tenon_input_bind_gamepad_button(
    TenonInput* input, uint32_t action, TenonGamepadButton button)
{
    if (button < TENON_GAMEPAD_BUTTON_SOUTH ||
        static_cast<uint32_t>(button) >=
            tenon::input::kGamepadButtonCapacity) {
        tenon::set_last_error("invalid gamepad button");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    return tenon::input::detail::appendBinding(
        input, action, tenon::input::BindingKind::GamepadButton,
        static_cast<uint32_t>(button), 1.0f);
}

extern "C" TenonResult tenon_input_bind_gamepad_axis(
    TenonInput* input, uint32_t action, TenonGamepadAxis axis, float scale)
{
    if (axis < TENON_GAMEPAD_AXIS_LEFT_X ||
        static_cast<uint32_t>(axis) >= tenon::input::kGamepadAxisCapacity) {
        tenon::set_last_error("invalid gamepad axis");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    return tenon::input::detail::appendBinding(
        input, action, tenon::input::BindingKind::GamepadAxis,
        static_cast<uint32_t>(axis), scale);
}
