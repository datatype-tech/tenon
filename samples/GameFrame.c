#include "GameSession.h"

#include <math.h>
#include <stdio.h>

static float clamp_float(float value, float minimum, float maximum)
{
    return value < minimum ? minimum : (value > maximum ? maximum : value);
}

static int blocked(const GalleryWorld* world, float x, float z)
{
    const float radius = 0.38f;
    if (x < -4.85f + radius || x > 4.85f - radius || z < -3.75f ||
        z > 10.0f) {
        return 1;
    }
    for (uint32_t index = 0; index < world->obstacle_count; ++index) {
        const GalleryObstacle* obstacle = &world->obstacles[index];
        if (x > obstacle->min_x - radius && x < obstacle->max_x + radius &&
            z > obstacle->min_z - radius && z < obstacle->max_z + radius) {
            return 1;
        }
    }
    return 0;
}

static void set_captured(GameSession* game, int captured)
{
    game->relative_mouse = captured;
    tenon_window_set_relative_mouse(game->window, captured);
    game_session_set_status(game, captured ? "mouse captured  ESC release"
                                           : "click to capture mouse");
}

static void process_event(GameSession* game, const TenonEvent* event)
{
    if (tenon_input_process_event(game->input, event) != TENON_OK) {
        fprintf(stderr, "input event: %s\n", tenon_last_error());
        game->running = 0;
        return;
    }
    if (event->type == TENON_EVENT_QUIT ||
        event->type == TENON_EVENT_WINDOW_CLOSE) {
        game->running = 0;
    } else if (event->type == TENON_EVENT_WINDOW_FOCUS_LOST) {
        set_captured(game, 0);
    } else if (event->type == TENON_EVENT_KEY_DOWN &&
               event->key == TENON_KEY_ESCAPE) {
        if (game->relative_mouse) {
            set_captured(game, 0);
        } else {
            game->running = 0;
        }
    } else if (event->type == TENON_EVENT_MOUSE_BUTTON_DOWN &&
               !game->relative_mouse) {
        set_captured(game, 1);
    }
}

static void poll_events(GameSession* game)
{
    TenonEvent event = {0};
    event.struct_size = sizeof(TenonEvent);
    for (;;) {
        if (tenon_engine_poll_event(game->engine, &event) != TENON_OK) {
            fprintf(stderr, "event: %s\n", tenon_last_error());
            game->running = 0;
            return;
        }
        if (event.type == TENON_EVENT_NONE) {
            return;
        }
        process_event(game, &event);
        if (!game->running) {
            return;
        }
    }
}

static void update_look(GameSession* game, float delta_seconds)
{
    float mouse_dx = 0.0f;
    float mouse_dy = 0.0f;
    tenon_input_mouse_delta(game->input, &mouse_dx, &mouse_dy);
    float yaw_delta = 0.0f;
    float pitch_delta = 0.0f;
    if (game->relative_mouse) {
        yaw_delta -= mouse_dx * 0.0022f;
        pitch_delta -= mouse_dy * 0.0018f;
    }
    yaw_delta -= tenon_input_action_value(game->input, game->look_x) *
                 2.4f * delta_seconds;
    pitch_delta -= tenon_input_action_value(game->input, game->look_y) *
                   1.8f * delta_seconds;
    game->yaw += yaw_delta;
    game->pitch = clamp_float(game->pitch + pitch_delta, -0.9f, 0.9f);
}

static void update_movement(GameSession* game, float delta_seconds)
{
    const float forward =
        clamp_float(tenon_input_action_value(game->input, game->move_forward) -
                        tenon_input_action_value(game->input, game->move_back),
                    -1.0f, 1.0f);
    const float right =
        clamp_float(tenon_input_action_value(game->input, game->move_right) -
                        tenon_input_action_value(game->input, game->move_left),
                    -1.0f, 1.0f);
    const float forward_x = sinf(game->yaw);
    const float forward_z = cosf(game->yaw);
    float move_x = forward * forward_x + right * forward_z;
    float move_z = forward * forward_z - right * forward_x;
    const float length = sqrtf(move_x * move_x + move_z * move_z);
    if (length <= 0.001f) {
        return;
    }
    const float speed = tenon_input_action_down(game->input, game->sprint)
                            ? 5.4f
                            : 2.8f;
    const float step =
        speed * delta_seconds * clamp_float(length, 0.0f, 1.0f) / length;
    const float next_x = game->player_x + move_x * step;
    const float next_z = game->player_z + move_z * step;
    if (!blocked(&game->world, next_x, game->player_z)) {
        game->player_x = next_x;
    }
    if (!blocked(&game->world, game->player_x, next_z)) {
        game->player_z = next_z;
    }
    game_session_try_collect(game, game->player_x, game->player_z);
}

static int render_frame(GameSession* game)
{
    game->camera.position = (TenonRenderVec3){
        game->player_x, game->player_y, game->player_z};
    const float cos_pitch = cosf(game->pitch);
    game->camera.target = (TenonRenderVec3){
        game->player_x + sinf(game->yaw) * cos_pitch,
        game->player_y + sinf(game->pitch),
        game->player_z + cosf(game->yaw) * cos_pitch};
    game->world.frame.frame_index = game->frame_index;
    game->world.frame.jitter_x_pixels =
        (game->frame_index & 1u) ? 0.25f : -0.25f;
    game->world.frame.jitter_y_pixels = -game->world.frame.jitter_x_pixels;
    game->world.frame.previous_camera =
        game->frame_index == 0 ? NULL : &game->world.camera;
    const TenonResult result = tenon_mortis_render_frame(
        game->mortis, &game->world.frame, &game->image);
    if (result == TENON_SKIP_FRAME) {
        return 1;
    }
    if (result != TENON_OK) {
        fprintf(stderr, "frame: %s\n", tenon_last_error());
        game->running = 0;
        return 0;
    }
    game->world.camera = game->camera;
    ++game->frame_index;
    return 1;
}

int game_session_frame(GameSession* game)
{
    if (!game_session_should_close(game)) {
        const float delta_seconds = 1.0f / 60.0f;
        if (tenon_input_begin_frame(game->input, delta_seconds) != TENON_OK) {
            fprintf(stderr, "input frame: %s\n", tenon_last_error());
            game->running = 0;
            return 0;
        }
        poll_events(game);
        if (!game->running) {
            return 0;
        }
        if (tenon_input_end_frame(game->input) != TENON_OK) {
            fprintf(stderr, "input update: %s\n", tenon_last_error());
            game->running = 0;
            return 0;
        }
        if (tenon_input_action_pressed(game->input, game->reset)) {
            game_session_reset_play(game);
        }
        if (tenon_input_focused(game->input)) {
            update_look(game, delta_seconds);
            update_movement(game, delta_seconds);
        }
        return render_frame(game);
    }
    return 0;
}
