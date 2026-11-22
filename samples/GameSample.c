#include "GalleryWorld.h"
#include <tenon/TenonMortis.h>

#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define TOKEN_COUNT 6

typedef struct Game {
    TenonEngine* engine;
    TenonWindow* window;
    TenonRenderer* renderer;
    TenonMortis* mortis;
    GalleryWorld world;
    TenonRenderCameraDesc camera;
    TenonRenderImageDesc image;
    uint32_t tokens[TOKEN_COUNT];
    TenonRenderVec3 token_positions[TOKEN_COUNT];
    int collected[TOKEN_COUNT];
    int score;
    int relative_mouse;
    uint32_t frame_index;
} Game;

static int parse_frames(int argc, char** argv)
{
    for (int i = 1; i < argc; ++i) {
        if (strcmp(argv[i], "--frames") == 0 && i + 1 < argc) {
            return atoi(argv[i + 1]);
        }
    }
    return 0;
}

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

static void set_title(Game* game, const char* suffix)
{
    char title[192];
    snprintf(title, sizeof(title),
             "Sun Gallery | %d/%d | WASD move  Shift run  R reset  %s",
             game->score, TOKEN_COUNT, suffix);
    tenon_window_set_title(game->window, title);
}

static void game_shutdown(Game* game)
{
    tenon_mortis_destroy(game->mortis);
    tenon_renderer_destroy(game->renderer);
    tenon_window_destroy(game->window);
    tenon_engine_shutdown(game->engine);
    tenon_engine_destroy(game->engine);
    gallery_world_destroy(&game->world);
    memset(game, 0, sizeof(*game));
}

static int game_start(Game* game)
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

    const TenonRenderVec3 positions[TOKEN_COUNT] = {
        {-3.2f, 0.9f, 2.2f}, {2.8f, 0.9f, 2.5f},
        {-2.9f, 0.9f, -2.0f}, {2.9f, 0.9f, -2.5f},
        {0.0f, 0.9f, 1.6f}, {-3.8f, 0.9f, -1.8f}};
    for (int index = 0; index < TOKEN_COUNT; ++index) {
        game->token_positions[index] = positions[index];
        game->tokens[index] = gallery_instance(
            game->world.geometry, game->world.cube, positions[index],
            (TenonRenderVec3){0.28f, 0.28f, 0.28f}, gallery_identity(),
            game->world.ember, (TenonRenderVec3){0.22f, 0.10f, 0.04f});
        if (game->tokens[index] == UINT32_MAX) {
            fprintf(stderr, "collectible: %s\n", tenon_last_error());
            return 0;
        }
    }
    game->camera = game->world.camera;
    game->camera.position = (TenonRenderVec3){2.55f, 1.62f, 8.2f};
    game->camera.vertical_fov_degrees = 58.0f;
    game->image.struct_size = sizeof(TenonRenderImageDesc);
    game->image.format = TENON_RENDER_IMAGE_RGBA8_UNORM;
    game->image.samples_per_pixel = 2;
    game->world.frame.camera = &game->camera;
    game->world.frame.exposure_ev = -0.35f;
    tenon_window_set_relative_mouse(game->window, 0);
    set_title(game, "click to capture mouse");
    return 1;
}
int main(int argc, char** argv)
{
    const int frame_limit = parse_frames(argc, argv);
    Game game;
    if (!game_start(&game)) {
        game_shutdown(&game);
        return 1;
    }
    float player_x = 2.55f;
    float player_y = 1.62f;
    float player_z = 8.2f;
    float yaw = atan2f(-2.9f, -11.0f);
    float pitch = -0.05f;
    int running = 1;
    int key_w = 0;
    int key_a = 0;
    int key_s = 0;
    int key_d = 0;
    int key_shift = 0;
    while (running && !tenon_window_should_close(game.window) &&
           !tenon_engine_should_close(game.engine)) {
        TenonEvent event = {0};
        event.struct_size = sizeof(TenonEvent);
        for (;;) {
            if (tenon_engine_poll_event(game.engine, &event) != TENON_OK) {
                running = 0;
                break;
            }
            if (event.type == TENON_EVENT_NONE) {
                break;
            }
            if (event.type == TENON_EVENT_QUIT ||
                event.type == TENON_EVENT_WINDOW_CLOSE) {
                running = 0;
            } else if (event.type == TENON_EVENT_WINDOW_FOCUS_LOST) {
                game.relative_mouse = 0;
                tenon_window_set_relative_mouse(game.window, 0);
                set_title(&game, "click to capture mouse");
            } else if (event.type == TENON_EVENT_KEY_DOWN) {
                if (event.key == TENON_KEY_ESCAPE) {
                    if (game.relative_mouse) {
                        game.relative_mouse = 0;
                        tenon_window_set_relative_mouse(game.window, 0);
                        set_title(&game, "click to capture mouse");
                    } else {
                        running = 0;
                    }
                } else if (event.key == TENON_KEY_W) { key_w = 1;
                } else if (event.key == TENON_KEY_A) { key_a = 1;
                } else if (event.key == TENON_KEY_S) { key_s = 1;
                } else if (event.key == TENON_KEY_D) { key_d = 1;
                } else if (event.key == TENON_KEY_LEFT_SHIFT) { key_shift = 1;
                } else if (event.key == TENON_KEY_R) {
                    for (int index = 0; index < TOKEN_COUNT; ++index) {
                        game.collected[index] = 0;
                        tenon_render_geometry_library_set_instance_visibility(
                            game.world.geometry, game.tokens[index], 1);
                    }
                    game.score = 0;
                    player_x = 2.55f;
                    player_z = 8.2f;
                    set_title(&game, "click to capture mouse");
                }
            } else if (event.type == TENON_EVENT_KEY_UP) {
                if (event.key == TENON_KEY_W) { key_w = 0;
                } else if (event.key == TENON_KEY_A) { key_a = 0;
                } else if (event.key == TENON_KEY_S) { key_s = 0;
                } else if (event.key == TENON_KEY_D) { key_d = 0;
                } else if (event.key == TENON_KEY_LEFT_SHIFT) { key_shift = 0;
                }
            } else if (event.type == TENON_EVENT_MOUSE_MOVE &&
                       game.relative_mouse) {
                yaw -= event.mouse_delta_x * 0.0022f;
                pitch = clamp_float(pitch - event.mouse_delta_y * 0.0018f,
                                    -0.9f, 0.9f);
            } else if (event.type == TENON_EVENT_MOUSE_BUTTON_DOWN &&
                       !game.relative_mouse) {
                game.relative_mouse = 1;
                tenon_window_set_relative_mouse(game.window, 1);
                set_title(&game, "mouse captured  ESC release");
            }
        }
        if (!running) {
            break;
        }
        const float speed = key_shift ? 5.4f : 2.8f;
        float forward_x = sinf(yaw);
        float forward_z = cosf(yaw);
        float right_x = cosf(yaw);
        float right_z = -sinf(yaw);
        float move_x = 0.0f;
        float move_z = 0.0f;
        if (key_w) {
            move_x += forward_x;
            move_z += forward_z;
        }
        if (key_s) {
            move_x -= forward_x;
            move_z -= forward_z;
        }
        if (key_d) {
            move_x += right_x;
            move_z += right_z;
        }
        if (key_a) {
            move_x -= right_x;
            move_z -= right_z;
        }
        const float length = sqrtf(move_x * move_x + move_z * move_z);
        if (length > 0.001f) {
            const float step = speed * (1.0f / 60.0f) / length;
            const float next_x = player_x + move_x * step;
            const float next_z = player_z + move_z * step;
            if (!blocked(&game.world, next_x, player_z)) {
                player_x = next_x;
            }
            if (!blocked(&game.world, player_x, next_z)) {
                player_z = next_z;
            }
        }
        for (int index = 0; index < TOKEN_COUNT; ++index) {
            if (game.collected[index]) {
                continue;
            }
            const float dx = player_x - game.token_positions[index].x;
            const float dz = player_z - game.token_positions[index].z;
            if (dx * dx + dz * dz < 1.25f) {
                game.collected[index] = 1;
                ++game.score;
                tenon_render_geometry_library_set_instance_visibility(
                    game.world.geometry, game.tokens[index], 0);
                set_title(&game, game.score == TOKEN_COUNT
                                     ? "collection complete  R replay"
                                     : "collect the glowing blocks");
            }
        }
        game.camera.position = (TenonRenderVec3){player_x, player_y, player_z};
        game.camera.target =
            (TenonRenderVec3){player_x + sinf(yaw) * cosf(pitch),
                              player_y + sinf(pitch),
                              player_z + cosf(yaw) * cosf(pitch)};
        game.world.frame.frame_index = game.frame_index;
        game.world.frame.jitter_x_pixels =
            (game.frame_index & 1u) ? 0.25f : -0.25f;
        game.world.frame.jitter_y_pixels = -game.world.frame.jitter_x_pixels;
        game.world.frame.previous_camera =
            game.frame_index == 0 ? NULL : &game.world.camera;
        const TenonResult result = tenon_mortis_render_frame(
            game.mortis, &game.world.frame, &game.image);
        if (result == TENON_SKIP_FRAME) {
            continue;
        }
        if (result != TENON_OK) {
            fprintf(stderr, "frame: %s\n", tenon_last_error());
            break;
        }
        game.world.camera = game.camera;
        ++game.frame_index;
        if (frame_limit > 0 && (int)game.frame_index >= frame_limit) {
            break;
        }
    }
    game_shutdown(&game);
    return 0;
}
