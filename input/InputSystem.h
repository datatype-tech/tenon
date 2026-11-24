#pragma once

#include <array>
#include <cstdint>
#include <memory>

#include "tenon/TenonInput.h"

namespace tenon::input {

class GamepadPoller;

constexpr uint32_t kKeyCapacity = 64;
constexpr uint32_t kMouseButtonCapacity = 8;
constexpr uint32_t kGamepadButtonCapacity = 32;
constexpr uint32_t kGamepadAxisCapacity = 8;

enum class BindingKind : uint8_t {
    None = 0,
    Key,
    MouseButton,
    MouseDelta,
    GamepadButton,
    GamepadAxis
};

struct ActionBinding {
    BindingKind kind = BindingKind::None;
    uint32_t code = 0;
    float scale = 1.0f;
};

struct Action {
    char name[TENON_INPUT_ACTION_NAME_SIZE]{};
    float deadzone = 0.0f;
    ActionBinding bindings[TENON_INPUT_MAX_BINDINGS]{};
    uint32_t binding_count = 0;
    float value = 0.0f;
    bool down = false;
    bool pressed = false;
    bool released = false;
    bool previous_down = false;
};

struct GamepadState {
    bool connected = false;
    std::array<bool, kGamepadButtonCapacity> buttons{};
    std::array<float, kGamepadAxisCapacity> axes{};
};

} // namespace tenon::input

struct TenonInput {
    std::array<bool, tenon::input::kKeyCapacity> keys{};
    std::array<bool, tenon::input::kMouseButtonCapacity> mouse_buttons{};
    std::array<tenon::input::Action, TENON_INPUT_MAX_ACTIONS> actions{};
    uint32_t action_count = 0;
    float mouse_x = 0.0f;
    float mouse_y = 0.0f;
    float mouse_delta_x = 0.0f;
    float mouse_delta_y = 0.0f;
    float delta_seconds = 0.0f;
    bool focused = true;
    tenon::input::GamepadState gamepad;
    std::unique_ptr<tenon::input::GamepadPoller> gamepad_poller;
};

namespace tenon::input {

void evaluateActions(TenonInput& input) noexcept;
void clearDeviceState(TenonInput& input) noexcept;
bool validAction(const TenonInput* input, uint32_t action) noexcept;
Action* mutableAction(TenonInput* input, uint32_t action) noexcept;
const Action* actionById(const TenonInput* input, uint32_t action) noexcept;

} // namespace tenon::input
