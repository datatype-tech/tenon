#include <tenon/TenonInput.h>

#include <math.h>
#include <stdio.h>
#include <string.h>

#define CHECK(condition)                                                       \
    do {                                                                       \
        if (!(condition)) {                                                    \
            fprintf(stderr, "check failed at line %d: %s\n", __LINE__,         \
                    #condition);                                               \
            return 1;                                                          \
        }                                                                      \
    } while (0)

static TenonEvent make_event(TenonEventType type)
{
    TenonEvent event = {0};
    event.struct_size = sizeof(TenonEvent);
    event.type = type;
    return event;
}

static TenonEvent key_event(TenonEventType type, TenonKey key)
{
    TenonEvent event = make_event(type);
    event.key = key;
    event.pressed = type == TENON_EVENT_KEY_DOWN;
    return event;
}

static int define(TenonInput* input, const char* name, float deadzone,
                  uint32_t* action)
{
    TenonInputActionDesc desc = {0};
    desc.struct_size = sizeof(TenonInputActionDesc);
    desc.name = name;
    desc.deadzone = deadzone;
    return tenon_input_define_action(input, &desc, action);
}

int main(void)
{
    CHECK(tenon_input_create(NULL) == NULL);

    TenonInputDesc desc = {sizeof(TenonInputDesc), 0};
    TenonInput* input = tenon_input_create(&desc);
    CHECK(input != NULL);
    CHECK(tenon_input_action_count(input) == 0);
    CHECK(tenon_input_find_action(input, "move") == 0);

    uint32_t move = 0;
    CHECK(define(input, "move", 0.0f, &move) == TENON_OK);
    CHECK(move == 1);
    CHECK(tenon_input_find_action(input, "move") == move);
    CHECK(define(input, "move", 0.0f, NULL) == TENON_ERROR_INVALID_ARGUMENT);
    TenonInputActionDesc bad_desc = {
        sizeof(TenonInputActionDesc), "bad", 1.5f};
    CHECK(tenon_input_define_action(input, &bad_desc, NULL) ==
          TENON_ERROR_INVALID_ARGUMENT);

    uint32_t look = 0;
    uint32_t reset = 0;
    uint32_t bounded = 0;
    CHECK(define(input, "look", 0.18f, &look) == TENON_OK);
    CHECK(define(input, "reset", 0.0f, &reset) == TENON_OK);
    CHECK(define(input, "bounded", 0.0f, &bounded) == TENON_OK);
    CHECK(tenon_input_action_count(input) == 4);
    for (int index = 0; index < 8; ++index) {
        CHECK(tenon_input_bind_key(input, bounded, TENON_KEY_SPACE) == TENON_OK);
    }
    CHECK(tenon_input_bind_key(input, bounded, TENON_KEY_SPACE) ==
          TENON_ERROR_UNSUPPORTED);
    CHECK(tenon_input_bind_key(input, move, TENON_KEY_W) == TENON_OK);
    CHECK(tenon_input_bind_key(input, move, TENON_KEY_UP) == TENON_OK);
    CHECK(tenon_input_bind_mouse_delta(input, look, TENON_MOUSE_AXIS_X,
                                       0.5f) == TENON_OK);
    CHECK(tenon_input_bind_key(input, reset, TENON_KEY_R) == TENON_OK);
    CHECK(tenon_input_bind_key(input, move, TENON_KEY_UNKNOWN) ==
          TENON_ERROR_INVALID_ARGUMENT);
    CHECK(tenon_input_bind_gamepad_axis(
              input, look, TENON_GAMEPAD_AXIS_LEFT_X, 1.0f) == TENON_OK);
    CHECK(tenon_input_gamepad_connected(input) == 0);
    CHECK(tenon_input_gamepad_axis(input, TENON_GAMEPAD_AXIS_LEFT_X) == 0.0f);
    CHECK(tenon_input_set_gamepad_rumble(input, 0.5f, 0.5f, 100) == 0);
    tenon_input_stop_gamepad_rumble(input);

    CHECK(tenon_input_begin_frame(input, 1.0f / 60.0f) == TENON_OK);
    CHECK(tenon_input_frame_delta(input) > 0.016f);

    TenonEvent down = key_event(TENON_EVENT_KEY_DOWN, TENON_KEY_W);
    CHECK(tenon_input_process_event(input, &down) == TENON_OK);
    TenonEvent motion = make_event(TENON_EVENT_MOUSE_MOVE);
    motion.mouse_x = 40.0f;
    motion.mouse_y = 30.0f;
    motion.mouse_delta_x = 10.0f;
    motion.mouse_delta_y = -4.0f;
    CHECK(tenon_input_process_event(input, &motion) == TENON_OK);
    CHECK(tenon_input_key_down(input, TENON_KEY_W) == 1);
    CHECK(tenon_input_end_frame(input) == TENON_OK);
    CHECK(tenon_input_action_value(input, move) == 1.0f);
    CHECK(tenon_input_action_down(input, move) == 1);
    CHECK(tenon_input_action_pressed(input, move) == 1);
    CHECK(tenon_input_action_released(input, move) == 0);
    CHECK(fabsf(tenon_input_action_value(input, look) - 5.0f) < 1.0e-5f);
    float mouse_x = 0.0f;
    float mouse_y = 0.0f;
    tenon_input_mouse_position(input, &mouse_x, &mouse_y);
    CHECK(mouse_x == 40.0f && mouse_y == 30.0f);

    CHECK(tenon_input_begin_frame(input, 1.0f / 60.0f) == TENON_OK);
    CHECK(tenon_input_end_frame(input) == TENON_OK);
    CHECK(tenon_input_action_down(input, move) == 1);
    CHECK(tenon_input_action_pressed(input, move) == 0);
    CHECK(tenon_input_action_value(input, look) == 0.0f);

    CHECK(tenon_input_begin_frame(input, 1.0f / 60.0f) == TENON_OK);
    TenonEvent lost = make_event(TENON_EVENT_WINDOW_FOCUS_LOST);
    CHECK(tenon_input_process_event(input, &lost) == TENON_OK);
    CHECK(tenon_input_focused(input) == 0);
    CHECK(tenon_input_key_down(input, TENON_KEY_W) == 0);
    CHECK(tenon_input_end_frame(input) == TENON_OK);
    CHECK(tenon_input_action_value(input, move) == 0.0f);
    CHECK(tenon_input_action_released(input, move) == 1);

    TenonEvent gained = make_event(TENON_EVENT_WINDOW_FOCUS_GAINED);
    CHECK(tenon_input_process_event(input, &gained) == TENON_OK);
    CHECK(tenon_input_focused(input) == 1);

    CHECK(tenon_input_begin_frame(input, 1.0f / 60.0f) == TENON_OK);
    CHECK(tenon_input_process_event(input, &down) == TENON_OK);
    CHECK(tenon_input_end_frame(input) == TENON_OK);
    CHECK(tenon_input_action_pressed(input, move) == 1);
    TenonEvent up = key_event(TENON_EVENT_KEY_UP, TENON_KEY_W);
    CHECK(tenon_input_begin_frame(input, 1.0f / 60.0f) == TENON_OK);
    CHECK(tenon_input_process_event(input, &up) == TENON_OK);
    CHECK(tenon_input_end_frame(input) == TENON_OK);
    CHECK(tenon_input_key_down(input, TENON_KEY_W) == 0);
    CHECK(tenon_input_action_released(input, move) == 1);
    TenonEvent bad = make_event(TENON_EVENT_KEY_DOWN);
    bad.struct_size = 0;
    CHECK(tenon_input_process_event(input, &bad) ==
          TENON_ERROR_INVALID_ARGUMENT);
    CHECK(tenon_input_begin_frame(input, -1.0f) ==
          TENON_ERROR_INVALID_ARGUMENT);

    CHECK(tenon_input_clear_bindings(input, move) == TENON_OK);
    CHECK(tenon_input_begin_frame(input, 1.0f / 60.0f) == TENON_OK);
    CHECK(tenon_input_process_event(input, &down) == TENON_OK);
    CHECK(tenon_input_end_frame(input) == TENON_OK);
    CHECK(tenon_input_action_value(input, move) == 0.0f);

    tenon_input_reset(input);
    CHECK(tenon_input_focused(input) == 1);
    CHECK(tenon_input_action_down(input, move) == 0);
    CHECK(tenon_input_action_value(input, reset) == 0.0f);
    tenon_input_destroy(input);

    printf("input test passed\n");
    return 0;
}
