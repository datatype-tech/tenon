#pragma once

#include <stdint.h>

#include <tenon/TenonInput.h>
#include <tenon/TenonMortis.h>

#include "GalleryWorld.h"

#define GAME_TOKEN_COUNT 6

typedef struct GameSession {
    TenonEngine* engine;
    TenonWindow* window;
    TenonRenderer* renderer;
    TenonMortis* mortis;
    TenonInput* input;
    GalleryWorld world;
    TenonRenderCameraDesc camera;
    TenonRenderImageDesc image;
    uint32_t tokens[GAME_TOKEN_COUNT];
    TenonRenderVec3 token_positions[GAME_TOKEN_COUNT];
    int collected[GAME_TOKEN_COUNT];
    int score;
    int relative_mouse;
    int running;
    uint32_t frame_index;
    float player_x;
    float player_y;
    float player_z;
    float yaw;
    float pitch;
    uint32_t move_forward;
    uint32_t move_back;
    uint32_t move_left;
    uint32_t move_right;
    uint32_t sprint;
    uint32_t reset;
    uint32_t look_x;
    uint32_t look_y;
} GameSession;

int game_session_start(GameSession* game);
int game_session_frame(GameSession* game);
int game_session_should_close(const GameSession* game);
void game_session_shutdown(GameSession* game);
void game_session_set_status(GameSession* game, const char* suffix);
void game_session_reset_play(GameSession* game);
int game_session_try_collect(GameSession* game, float x, float z);
