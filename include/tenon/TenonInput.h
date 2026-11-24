/*
 * Tenon input: reusable action mapping and raw device state.
 *
 * The module is independent from the renderer. Feed it the events returned by
 * tenon_engine_poll_event, then read raw state or mapped actions once per
 * frame. It performs no window or rendering work and can be used headlessly.
 *
 * Threading: an input context is not thread-safe. Create, feed, query and
 * destroy it on the same thread. Destroy it before tenon_engine_shutdown when
 * gamepad polling is enabled.
 */
#ifndef TENON_TENON_INPUT_H
#define TENON_TENON_INPUT_H

#include <stdint.h>

#include "tenon/TenonEngine.h"

#ifdef __cplusplus
extern "C" {
#endif

#define TENON_INPUT_MAX_ACTIONS 64u
#define TENON_INPUT_MAX_BINDINGS 8u
#define TENON_INPUT_ACTION_NAME_SIZE 64u

typedef struct TenonInput TenonInput;

typedef enum TenonMouseAxis {
    TENON_MOUSE_AXIS_X = 1,
    TENON_MOUSE_AXIS_Y = 2
} TenonMouseAxis;

/* Neutral face-button names; SOUTH/EAST/WEST/NORTH map to A/B/X/Y on an
 * Xbox-style pad. The numeric values are part of the C ABI. */
typedef enum TenonGamepadButton {
    TENON_GAMEPAD_BUTTON_UNKNOWN = 0,
    TENON_GAMEPAD_BUTTON_SOUTH = 1,
    TENON_GAMEPAD_BUTTON_EAST = 2,
    TENON_GAMEPAD_BUTTON_WEST = 3,
    TENON_GAMEPAD_BUTTON_NORTH = 4,
    TENON_GAMEPAD_BUTTON_BACK = 5,
    TENON_GAMEPAD_BUTTON_GUIDE = 6,
    TENON_GAMEPAD_BUTTON_START = 7,
    TENON_GAMEPAD_BUTTON_LEFT_STICK = 8,
    TENON_GAMEPAD_BUTTON_RIGHT_STICK = 9,
    TENON_GAMEPAD_BUTTON_LEFT_SHOULDER = 10,
    TENON_GAMEPAD_BUTTON_RIGHT_SHOULDER = 11,
    TENON_GAMEPAD_BUTTON_DPAD_UP = 12,
    TENON_GAMEPAD_BUTTON_DPAD_DOWN = 13,
    TENON_GAMEPAD_BUTTON_DPAD_LEFT = 14,
    TENON_GAMEPAD_BUTTON_DPAD_RIGHT = 15
} TenonGamepadButton;

typedef enum TenonGamepadAxis {
    TENON_GAMEPAD_AXIS_UNKNOWN = 0,
    TENON_GAMEPAD_AXIS_LEFT_X = 1,
    TENON_GAMEPAD_AXIS_LEFT_Y = 2,
    TENON_GAMEPAD_AXIS_RIGHT_X = 3,
    TENON_GAMEPAD_AXIS_RIGHT_Y = 4,
    TENON_GAMEPAD_AXIS_LEFT_TRIGGER = 5,
    TENON_GAMEPAD_AXIS_RIGHT_TRIGGER = 6
} TenonGamepadAxis;

typedef struct TenonInputDesc {
    uint32_t struct_size;
    /* Requires an SDL gamepad subsystem initialized by the engine. Keyboard
     * and mouse input work without it. */
    int enable_gamepad;
} TenonInputDesc;

typedef struct TenonInputActionDesc {
    uint32_t struct_size;
    const char* name; /* UTF-8, copied, at most 63 bytes. */
    /* Applied to axis bindings in 0..0.95. Digital bindings ignore it. */
    float deadzone;
} TenonInputActionDesc;

TENON_API TenonInput* tenon_input_create(const TenonInputDesc* desc);
TENON_API void tenon_input_destroy(TenonInput* input);

/* Action ids start at 1; 0 is never a valid action. */
TENON_API TenonResult tenon_input_define_action(
    TenonInput* input, const TenonInputActionDesc* desc, uint32_t* out_action);
TENON_API uint32_t tenon_input_find_action(const TenonInput* input,
                                           const char* name);
TENON_API uint32_t tenon_input_action_count(const TenonInput* input);
TENON_API TenonResult tenon_input_clear_bindings(TenonInput* input,
                                                 uint32_t action);

TENON_API TenonResult tenon_input_bind_key(TenonInput* input,
                                           uint32_t action, TenonKey key);
TENON_API TenonResult tenon_input_bind_mouse_button(
    TenonInput* input, uint32_t action, TenonMouseButton button);
TENON_API TenonResult tenon_input_bind_mouse_delta(
    TenonInput* input, uint32_t action, TenonMouseAxis axis, float scale);
TENON_API TenonResult tenon_input_bind_gamepad_button(
    TenonInput* input, uint32_t action, TenonGamepadButton button);
TENON_API TenonResult tenon_input_bind_gamepad_axis(
    TenonInput* input, uint32_t action, TenonGamepadAxis axis, float scale);

/* Call begin_frame before feeding this frame's events and end_frame after.
 * end_frame polls gamepads and recomputes action values and edges. */
TENON_API TenonResult tenon_input_begin_frame(TenonInput* input,
                                              float delta_seconds);
TENON_API TenonResult tenon_input_process_event(TenonInput* input,
                                                const TenonEvent* event);
TENON_API TenonResult tenon_input_end_frame(TenonInput* input);
TENON_API void tenon_input_reset(TenonInput* input);
TENON_API int tenon_input_focused(const TenonInput* input);
TENON_API float tenon_input_frame_delta(const TenonInput* input);

/* Query values after end_frame. Mouse delta is accumulated during the frame
 * and reset by begin_frame. Digital bindings contribute 1; analog bindings
 * keep their signed magnitude, so a mouse-delta action can exceed 1 and should
 * be scaled by the caller. `down` means |value| >= 0.5. */
TENON_API float tenon_input_action_value(const TenonInput* input,
                                         uint32_t action);
TENON_API int tenon_input_action_down(const TenonInput* input,
                                      uint32_t action);
TENON_API int tenon_input_action_pressed(const TenonInput* input,
                                         uint32_t action);
TENON_API int tenon_input_action_released(const TenonInput* input,
                                          uint32_t action);

TENON_API int tenon_input_key_down(const TenonInput* input, TenonKey key);
TENON_API int tenon_input_mouse_button_down(const TenonInput* input,
                                            TenonMouseButton button);
TENON_API void tenon_input_mouse_position(const TenonInput* input, float* x,
                                          float* y);
TENON_API void tenon_input_mouse_delta(const TenonInput* input, float* x,
                                       float* y);
TENON_API int tenon_input_gamepad_connected(const TenonInput* input);
TENON_API int tenon_input_gamepad_button_down(
    const TenonInput* input, TenonGamepadButton button);
TENON_API float tenon_input_gamepad_axis(const TenonInput* input,
                                         TenonGamepadAxis axis);
/* Low/high are clamped to 0..1. Returns 1 when a connected pad accepted the
 * command. duration_ms 0 stops immediately. */
TENON_API int tenon_input_set_gamepad_rumble(TenonInput* input, float low,
                                             float high,
                                             uint32_t duration_ms);
TENON_API void tenon_input_stop_gamepad_rumble(TenonInput* input);

#ifdef __cplusplus
}
#endif

#endif /* TENON_TENON_INPUT_H */
