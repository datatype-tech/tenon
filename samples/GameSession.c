#include "GameSession.h"

#include <math.h>
#include <stdio.h>
#include <string.h>

static const TenonRenderVec3 kTokenPositions[GAME_TOKEN_COUNT] = {
    {-3.2f, 0.9f, 2.2f}, {2.8f, 0.9f, 2.5f},
    {-2.9f, 0.9f, -2.0f}, {2.9f, 0.9f, -2.5f},
    {0.0f, 0.9f, 1.6f}, {-3.8f, 0.9f, -1.8f}};

void game_session_set_status(GameSession* game, const char* suffix)
{
    char title[192];
    snprintf(title, sizeof(title),
             "Sun Gallery | %d/%d | WASD/Stick move  Shift/RB run  "
             "R/Back reset  %s",
             game->score, GAME_TOKEN_COUNT, suffix);
    tenon_window_set_title(game->window, title);
}

static int add_action(TenonInput* input, const char* name, float deadzone,
                      uint32_t* action)
{
    TenonInputActionDesc desc = {0};
    desc.struct_size = sizeof(TenonInputActionDesc);
    desc.name = name;
    desc.deadzone = deadzone;
    if (tenon_input_define_action(input, &desc, action) != TENON_OK) {
        fprintf(stderr, "input action %s: %s\n", name, tenon_last_error());
        return 0;
    }
    return 1;
}

static int bind_axis(TenonInput* input, uint32_t action,
                     TenonGamepadAxis axis, float scale)
{
    return tenon_input_bind_gamepad_axis(input, action, axis, scale) ==
           TENON_OK;
}

static int setup_input(GameSession* game)
{
    TenonInputDesc desc = {sizeof(TenonInputDesc), 1};
    game->input = tenon_input_create(&desc);
    if (game->input == NULL) {
        fprintf(stderr, "input: %s\n", tenon_last_error());
        return 0;
    }
    if (!add_action(game->input, "move_forward", 0.18f,
                    &game->move_forward) ||
        !add_action(game->input, "move_back", 0.18f, &game->move_back) ||
        !add_action(game->input, "move_left", 0.18f, &game->move_left) ||
        !add_action(game->input, "move_right", 0.18f, &game->move_right) ||
        !add_action(game->input, "sprint", 0.0f, &game->sprint) ||
        !add_action(game->input, "reset", 0.0f, &game->reset) ||
        !add_action(game->input, "look_x", 0.18f, &game->look_x) ||
        !add_action(game->input, "look_y", 0.18f, &game->look_y)) {
        return 0;
    }
    TenonInput* input = game->input;
    if (tenon_input_bind_key(input, game->move_forward, TENON_KEY_W) !=
            TENON_OK ||
        tenon_input_bind_key(input, game->move_back, TENON_KEY_S) != TENON_OK ||
        tenon_input_bind_key(input, game->move_left, TENON_KEY_A) != TENON_OK ||
        tenon_input_bind_key(input, game->move_right, TENON_KEY_D) !=
            TENON_OK ||
        tenon_input_bind_key(input, game->sprint, TENON_KEY_LEFT_SHIFT) !=
            TENON_OK ||
        tenon_input_bind_key(input, game->reset, TENON_KEY_R) != TENON_OK ||
        tenon_input_bind_gamepad_button(
            input, game->sprint, TENON_GAMEPAD_BUTTON_RIGHT_SHOULDER) !=
            TENON_OK ||
        tenon_input_bind_gamepad_button(
            input, game->reset, TENON_GAMEPAD_BUTTON_BACK) != TENON_OK ||
        !bind_axis(input, game->move_forward, TENON_GAMEPAD_AXIS_LEFT_Y,
                   -1.0f) ||
        !bind_axis(input, game->move_back, TENON_GAMEPAD_AXIS_LEFT_Y, 1.0f) ||
        !bind_axis(input, game->move_left, TENON_GAMEPAD_AXIS_LEFT_X, -1.0f) ||
        !bind_axis(input, game->move_right, TENON_GAMEPAD_AXIS_LEFT_X, 1.0f) ||
        !bind_axis(input, game->look_x, TENON_GAMEPAD_AXIS_RIGHT_X, 1.0f) ||
        !bind_axis(input, game->look_y, TENON_GAMEPAD_AXIS_RIGHT_Y, 1.0f)) {
        fprintf(stderr, "input binding: %s\n", tenon_last_error());
        return 0;
    }
    return 1;
}

void game_session_reset_play(GameSession* game)
{
    for (int index = 0; index < GAME_TOKEN_COUNT; ++index) {
        game->collected[index] = 0;
        tenon_render_geometry_library_set_instance_visibility(
            game->world.geometry, game->tokens[index], 1);
    }
    game->score = 0;
    game->player_x = 2.55f;
    game->player_y = 1.62f;
    game->player_z = 8.2f;
    game->yaw = atan2f(-2.9f, -11.0f);
    game->pitch = -0.05f;
    game->camera.position =
        (TenonRenderVec3){game->player_x, game->player_y, game->player_z};
    game->camera.target =
        (TenonRenderVec3){game->player_x + sinf(game->yaw),
                          game->player_y + sinf(game->pitch),
                          game->player_z + cosf(game->yaw)};
    game_session_set_status(game, game->relative_mouse
                                     ? "mouse captured  ESC release"
                                     : "click to capture mouse");
}


int game_session_try_collect(GameSession* game, float x, float z)
{
    for (int index = 0; index < GAME_TOKEN_COUNT; ++index) {
        if (game->collected[index]) {
            continue;
        }
        const float dx = x - game->token_positions[index].x;
        const float dz = z - game->token_positions[index].z;
        if (dx * dx + dz * dz >= 1.25f) {
            continue;
        }
        game->collected[index] = 1;
        ++game->score;
        tenon_render_geometry_library_set_instance_visibility(
            game->world.geometry, game->tokens[index], 0);
        game_session_set_status(
            game, game->score == GAME_TOKEN_COUNT
                      ? "collection complete  R replay"
                      : "collect the glowing blocks");
        return 1;
    }
    return 0;
}

int game_session_start(GameSession* game)
{
    memset(game, 0, sizeof(*game));
    TenonEngineDesc engine_desc = {
        sizeof(TenonEngineDesc), "Sun Gallery", 1, TENON_API_VERSION, 0};
    game->engine = tenon_engine_create(&engine_desc);
    if (game->engine == NULL ||
        tenon_engine_initialize(game->engine) != TENON_OK) {
        fprintf(stderr, "engine: %s\n", tenon_last_error());
        return 0;
    }
    TenonWindowDesc window_desc = {
        sizeof(TenonWindowDesc), "Sun Gallery", 960, 540, 1, 1};
    game->window = tenon_window_create(game->engine, &window_desc);
    TenonRendererDesc renderer_desc = {sizeof(TenonRendererDesc), 1};
    game->renderer =
        game->window != NULL
            ? tenon_renderer_create(game->engine, game->window, &renderer_desc)
            : NULL;
    if (game->renderer == NULL) {
        fprintf(stderr, "window/renderer: %s\n", tenon_last_error());
        return 0;
    }
    TenonMortisDesc mortis_desc = {sizeof(TenonMortisDesc), 4};
    game->mortis = tenon_mortis_create(game->renderer, &mortis_desc);
    if (game->mortis == NULL || !gallery_world_create(&game->world)) {
        fprintf(stderr, "Mortis/scene: %s\n", tenon_last_error());
        return 0;
    }
    for (int index = 0; index < GAME_TOKEN_COUNT; ++index) {
        game->token_positions[index] = kTokenPositions[index];
        game->tokens[index] = gallery_instance(
            game->world.geometry, game->world.cube,
            kTokenPositions[index], (TenonRenderVec3){0.28f, 0.28f, 0.28f},
            gallery_identity(), game->world.ember,
            (TenonRenderVec3){0.22f, 0.10f, 0.04f});
        if (game->tokens[index] == UINT32_MAX) {
            fprintf(stderr, "collectible: %s\n", tenon_last_error());
            return 0;
        }
    }
    if (!setup_input(game)) {
        return 0;
    }
    game->camera = game->world.camera;
    game->camera.position = (TenonRenderVec3){2.55f, 1.62f, 8.2f};
    game->camera.vertical_fov_degrees = 58.0f;
    game->image.struct_size = sizeof(TenonRenderImageDesc);
    game->image.format = TENON_RENDER_IMAGE_RGBA8_UNORM;
    game->image.samples_per_pixel = 2;
    game->world.frame.camera = &game->camera;
    game->world.frame.exposure_ev = -0.35f;
    game->running = 1;
    tenon_window_set_relative_mouse(game->window, 0);
    game_session_reset_play(game);
    return 1;
}

int game_session_should_close(const GameSession* game)
{
    return game->running == 0 || game->window == NULL || game->engine == NULL ||
           tenon_window_should_close(game->window) ||
           tenon_engine_should_close(game->engine);
}

void game_session_shutdown(GameSession* game)
{
    if (game == NULL) {
        return;
    }
    tenon_input_destroy(game->input);
    game->input = NULL;
    tenon_mortis_destroy(game->mortis);
    game->mortis = NULL;
    tenon_renderer_destroy(game->renderer);
    game->renderer = NULL;
    tenon_window_destroy(game->window);
    game->window = NULL;
    if (game->engine != NULL) {
        tenon_engine_shutdown(game->engine);
        tenon_engine_destroy(game->engine);
        game->engine = NULL;
    }
    gallery_world_destroy(&game->world);
    game->running = 0;
}
