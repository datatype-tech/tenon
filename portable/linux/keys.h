#ifndef TENON_SDL_KEYS_H
#define TENON_SDL_KEYS_H
static const int keys[SDL_SCANCODE_COUNT] = {[SDL_SCANCODE_LEFT] = LEFT_KEY,
                                             [SDL_SCANCODE_A] = LEFT_KEY,
                                             [SDL_SCANCODE_RIGHT] = RIGHT_KEY,
                                             [SDL_SCANCODE_D] = RIGHT_KEY,
                                             [SDL_SCANCODE_UP] = UP_KEY | UP_JUMP,
                                             [SDL_SCANCODE_W] = JUMP,
                                             [SDL_SCANCODE_I] = AIM_UP,
                                             [SDL_SCANCODE_DOWN] = DOWN_KEY,
                                             [SDL_SCANCODE_S] = AIM_DOWN,
                                             [SDL_SCANCODE_SPACE] = JUMP,
                                             [SDL_SCANCODE_J] = FIRE,
                                             [SDL_SCANCODE_K] = DASH,
                                             [SDL_SCANCODE_LSHIFT] = DASH,
                                             [SDL_SCANCODE_L] = GUARD,
                                             [SDL_SCANCODE_RETURN] = ACCEPT,
                                             [SDL_SCANCODE_P] = PAUSE_KEY,
                                             [SDL_SCANCODE_R] = RESTART,
                                             [SDL_SCANCODE_M] = MUTE_KEY,
                                             [SDL_SCANCODE_ESCAPE] = BACK_KEY | EXIT_KEY,
                                             [SDL_SCANCODE_TAB] = NEXT_KEY,
                                             [SDL_SCANCODE_F1] = PICTURE_KEY,
                                             [SDL_SCANCODE_F2] = SETTINGS,
                                             [SDL_SCANCODE_F3] = DEBUG_INFO,
                                             [SDL_SCANCODE_F4] = AA_KEY,
                                             [SDL_SCANCODE_F5] = FILTER_KEY,
                                             [SDL_SCANCODE_F6] = DEBUG_HOLD,
                                             [SDL_SCANCODE_F7] = DEBUG_STEP,
                                             [SDL_SCANCODE_F8] = PHOTO_KEY,
                                             [SDL_SCANCODE_F9] = VIEW_KEY,
                                             [SDL_SCANCODE_BACKSPACE] = BACK_KEY};
static int key(int scancode) {
    int id = 0;
    if (scancode >= SDL_SCANCODE_A && scancode <= SDL_SCANCODE_Z)
        id = 'A' + scancode - SDL_SCANCODE_A;
    else if (scancode >= SDL_SCANCODE_1 && scancode <= SDL_SCANCODE_0)
        id = '0' + (1 + scancode - SDL_SCANCODE_1) % 10;
    else if (scancode == SDL_SCANCODE_SPACE)
        id = ' ';
    else if (scancode == SDL_SCANCODE_LSHIFT)
        id = MODIFIER_SHIFT;
    if (input.bindings.keys[id])
        return input.bindings.keys[id] - 1;
    if (input.orbit || input.menu) {
        if (scancode == SDL_SCANCODE_W)
            return AIM_UP;
        if (scancode == SDL_SCANCODE_UP)
            return AIM_UP | UP_KEY;
        if (scancode == SDL_SCANCODE_DOWN)
            return AIM_DOWN | DOWN_KEY;
    }
    return keys[scancode];
}
#endif
