#pragma once

#include <memory>

#include "input/InputSystem.h"

namespace tenon::input {

/** Owns one SDL gamepad and refreshes the public input state each frame. */
class GamepadPoller {
public:
    static std::unique_ptr<GamepadPoller> create();
    ~GamepadPoller();
    GamepadPoller(const GamepadPoller&) = delete;
    GamepadPoller& operator=(const GamepadPoller&) = delete;

    void poll(GamepadState& state) noexcept;
    bool rumble(float low, float high, uint32_t duration_ms) noexcept;

private:
    GamepadPoller() = default;
    void openFirstAvailable() noexcept;
    void close() noexcept;

    void* gamepad_ = nullptr;
    uint32_t instance_id_ = 0;
};

} // namespace tenon::input
