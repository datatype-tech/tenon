#include "GameSession.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int parse_frames(int argc, char** argv)
{
    for (int index = 1; index < argc; ++index) {
        if (strcmp(argv[index], "--frames") == 0 && index + 1 < argc) {
            return atoi(argv[index + 1]);
        }
    }
    return 0;
}

int main(int argc, char** argv)
{
    const int frame_limit = parse_frames(argc, argv);
    GameSession game;
    if (!game_session_start(&game)) {
        game_session_shutdown(&game);
        return 1;
    }
    while (!game_session_should_close(&game)) {
        if (!game_session_frame(&game)) {
            break;
        }
        if (frame_limit > 0 && (int)game.frame_index >= frame_limit) {
            break;
        }
    }
    game_session_shutdown(&game);
    return 0;
}
