#pragma once

#include <cstdint>
#include <string>

#include "tenon/TenonEngine.h"

namespace tenon::platform {

enum class EventType {
    None,
    Quit,
    WindowClose,
    WindowResize,
    KeyDown,
    KeyUp,
    MouseMove,
    MouseButtonDown,
    MouseButtonUp,
    WindowFocusGained,
    WindowFocusLost
};

struct Event {
    EventType type = EventType::None;
    uint32_t window_id = 0;
    TenonKey key = TENON_KEY_UNKNOWN;
    TenonMouseButton button = TENON_MOUSE_BUTTON_LEFT;
    uint32_t modifiers = 0;
    float mouse_x = 0.0f;
    float mouse_y = 0.0f;
    float mouse_delta_x = 0.0f;
    float mouse_delta_y = 0.0f;
};

bool initialize(std::string& error);
void shutdown() noexcept;
bool poll_event(Event* event, bool* has_event, std::string& error);

} // namespace tenon::platform
