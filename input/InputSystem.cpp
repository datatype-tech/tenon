#include "input/InputSystem.h"

#include <cmath>
#include <new>

#include "core/ErrorState.h"
#include "input/InputGamepad.h"

extern "C" TenonInput* tenon_input_create(const TenonInputDesc* desc)
{
    if (desc == nullptr || desc->struct_size != sizeof(TenonInputDesc)) {
        tenon::set_last_error("invalid input descriptor");
        return nullptr;
    }
    try {
        TenonInput* input = new (std::nothrow) TenonInput;
        if (input == nullptr) {
            tenon::set_last_error("out of memory creating input context");
            return nullptr;
        }
        if (desc->enable_gamepad != 0) {
            input->gamepad_poller =
                tenon::input::GamepadPoller::create();
        }
        return input;
    } catch (...) {
        tenon::set_last_error("failed to create input context");
        return nullptr;
    }
}

extern "C" void tenon_input_destroy(TenonInput* input)
{
    delete input;
}

extern "C" TenonResult tenon_input_begin_frame(TenonInput* input,
                                               float delta_seconds)
{
    if (input == nullptr) {
        tenon::set_last_error("null input context");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    if (!std::isfinite(delta_seconds) || delta_seconds < 0.0f) {
        tenon::set_last_error("invalid input frame delta");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    input->delta_seconds = delta_seconds;
    input->mouse_delta_x = 0.0f;
    input->mouse_delta_y = 0.0f;
    for (uint32_t index = 0; index < input->action_count; ++index) {
        tenon::input::Action& action = input->actions[index];
        action.previous_down = action.down;
        action.pressed = false;
        action.released = false;
    }
    return TENON_OK;
}

extern "C" TenonResult tenon_input_process_event(TenonInput* input,
                                                 const TenonEvent* event)
{
    if (input == nullptr || event == nullptr ||
        event->struct_size != sizeof(TenonEvent)) {
        tenon::set_last_error("invalid input event");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    if ((event->type == TENON_EVENT_MOUSE_MOVE ||
         event->type == TENON_EVENT_MOUSE_BUTTON_DOWN ||
         event->type == TENON_EVENT_MOUSE_BUTTON_UP) &&
        (!std::isfinite(event->mouse_x) || !std::isfinite(event->mouse_y) ||
         !std::isfinite(event->mouse_delta_x) ||
         !std::isfinite(event->mouse_delta_y))) {
        tenon::set_last_error("input event contains a non-finite mouse value");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    switch (event->type) {
    case TENON_EVENT_KEY_DOWN:
    case TENON_EVENT_KEY_UP:
        if (event->key > TENON_KEY_UNKNOWN &&
            static_cast<uint32_t>(event->key) <
                tenon::input::kKeyCapacity) {
            input->keys[static_cast<uint32_t>(event->key)] =
                event->type == TENON_EVENT_KEY_DOWN;
        }
        break;
    case TENON_EVENT_MOUSE_MOVE:
        input->mouse_x = event->mouse_x;
        input->mouse_y = event->mouse_y;
        input->mouse_delta_x += event->mouse_delta_x;
        input->mouse_delta_y += event->mouse_delta_y;
        break;
    case TENON_EVENT_MOUSE_BUTTON_DOWN:
    case TENON_EVENT_MOUSE_BUTTON_UP:
        if (event->button >= TENON_MOUSE_BUTTON_LEFT &&
            static_cast<uint32_t>(event->button) <
                tenon::input::kMouseButtonCapacity) {
            input->mouse_buttons[static_cast<uint32_t>(event->button)] =
                event->type == TENON_EVENT_MOUSE_BUTTON_DOWN;
        }
        input->mouse_x = event->mouse_x;
        input->mouse_y = event->mouse_y;
        break;
    case TENON_EVENT_WINDOW_FOCUS_GAINED:
        input->focused = true;
        break;
    case TENON_EVENT_WINDOW_FOCUS_LOST:
        input->focused = false;
        tenon::input::clearDeviceState(*input);
        break;
    case TENON_EVENT_QUIT:
    case TENON_EVENT_WINDOW_CLOSE:
        tenon::input::clearDeviceState(*input);
        break;
    default:
        break;
    }
    return TENON_OK;
}

extern "C" TenonResult tenon_input_end_frame(TenonInput* input)
{
    if (input == nullptr) {
        tenon::set_last_error("null input context");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    if (input->gamepad_poller) {
        input->gamepad_poller->poll(input->gamepad);
    } else {
        input->gamepad = {};
    }
    tenon::input::evaluateActions(*input);
    return TENON_OK;
}

extern "C" void tenon_input_reset(TenonInput* input)
{
    if (input == nullptr) {
        return;
    }
    tenon::input::clearDeviceState(*input);
    input->mouse_x = 0.0f;
    input->mouse_y = 0.0f;
    input->delta_seconds = 0.0f;
    input->gamepad = {};
    for (uint32_t index = 0; index < input->action_count; ++index) {
        tenon::input::Action& action = input->actions[index];
        action.value = 0.0f;
        action.down = false;
        action.pressed = false;
        action.released = false;
        action.previous_down = false;
    }
}
