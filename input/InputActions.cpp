#include "input/InputSystem.h"

#include <cmath>
#include <cstdio>
#include <cstring>

#include "core/ErrorState.h"

namespace tenon::input {

bool validAction(const TenonInput* input, uint32_t action) noexcept
{
    return input != nullptr && action != 0 && action <= input->action_count;
}

Action* mutableAction(TenonInput* input, uint32_t action) noexcept
{
    return validAction(input, action) ? &input->actions[action - 1] : nullptr;
}

const Action* actionById(const TenonInput* input, uint32_t action) noexcept
{
    return validAction(input, action) ? &input->actions[action - 1] : nullptr;
}

void evaluateActions(TenonInput& input) noexcept
{
    for (uint32_t index = 0; index < input.action_count; ++index) {
        Action& action = input.actions[index];
        float digital = 0.0f;
        float analog = 0.0f;
        for (uint32_t slot = 0; slot < action.binding_count; ++slot) {
            const ActionBinding& binding = action.bindings[slot];
            switch (binding.kind) {
            case BindingKind::Key:
                if (binding.code < kKeyCapacity && input.keys[binding.code]) {
                    digital = 1.0f;
                }
                break;
            case BindingKind::MouseButton:
                if (binding.code < kMouseButtonCapacity &&
                    input.mouse_buttons[binding.code]) {
                    digital = 1.0f;
                }
                break;
            case BindingKind::GamepadButton:
                if (input.gamepad.connected &&
                    binding.code < kGamepadButtonCapacity &&
                    input.gamepad.buttons[binding.code]) {
                    digital = 1.0f;
                }
                break;
            case BindingKind::MouseDelta:
                analog += (binding.code == TENON_MOUSE_AXIS_X
                               ? input.mouse_delta_x
                               : input.mouse_delta_y) *
                          binding.scale;
                break;
            case BindingKind::GamepadAxis: {
                if (!input.gamepad.connected ||
                    binding.code >= kGamepadAxisCapacity) {
                    break;
                }
                const float raw = input.gamepad.axes[binding.code];
                const float magnitude = std::fabs(raw);
                if (magnitude <= action.deadzone) {
                    break;
                }
                const float normalized =
                    (raw < 0.0f ? -1.0f : 1.0f) *
                    (magnitude - action.deadzone) /
                    (1.0f - action.deadzone);
                analog += normalized * binding.scale;
                break;
            }
            case BindingKind::None:
                break;
            }
        }
        const float value = digital + analog;
        const bool down = std::fabs(value) >= 0.5f;
        action.value = value;
        action.down = down;
        action.pressed = down && !action.previous_down;
        action.released = !down && action.previous_down;
    }
}

void clearDeviceState(TenonInput& input) noexcept
{
    input.keys.fill(false);
    input.mouse_buttons.fill(false);
    input.mouse_delta_x = 0.0f;
    input.mouse_delta_y = 0.0f;
}

} // namespace tenon::input

extern "C" TenonResult tenon_input_define_action(
    TenonInput* input, const TenonInputActionDesc* desc, uint32_t* out_action)
{
    if (input == nullptr || desc == nullptr ||
        desc->struct_size != sizeof(TenonInputActionDesc) ||
        desc->name == nullptr || desc->name[0] == '\0' ||
        !std::isfinite(desc->deadzone) || desc->deadzone < 0.0f ||
        desc->deadzone > 0.95f) {
        tenon::set_last_error("invalid input action descriptor");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    if (std::strlen(desc->name) >= TENON_INPUT_ACTION_NAME_SIZE) {
        tenon::set_last_error("input action name is too long");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    if (tenon_input_find_action(input, desc->name) != 0) {
        tenon::set_last_error("input action already exists");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    if (input->action_count >= TENON_INPUT_MAX_ACTIONS) {
        tenon::set_last_error("input action table is full");
        return TENON_ERROR_UNSUPPORTED;
    }
    tenon::input::Action& action = input->actions[input->action_count];
    std::snprintf(action.name, sizeof(action.name), "%s", desc->name);
    action.deadzone = desc->deadzone;
    const uint32_t id = ++input->action_count;
    if (out_action != nullptr) {
        *out_action = id;
    }
    return TENON_OK;
}

extern "C" uint32_t tenon_input_find_action(const TenonInput* input,
                                            const char* name)
{
    if (input == nullptr || name == nullptr) {
        return 0;
    }
    for (uint32_t index = 0; index < input->action_count; ++index) {
        if (std::strcmp(input->actions[index].name, name) == 0) {
            return index + 1;
        }
    }
    return 0;
}

extern "C" uint32_t tenon_input_action_count(const TenonInput* input)
{
    return input != nullptr ? input->action_count : 0;
}

extern "C" TenonResult tenon_input_clear_bindings(TenonInput* input,
                                                  uint32_t action)
{
    tenon::input::Action* target = tenon::input::mutableAction(input, action);
    if (target == nullptr) {
        tenon::set_last_error("invalid input action");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    target->binding_count = 0;
    return TENON_OK;
}
