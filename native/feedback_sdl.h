#ifndef TENON_FEEDBACK_SDL_H
#define TENON_FEEDBACK_SDL_H
#include <SDL3/SDL.h>
#include <stdint.h>

/** Each executable owns a single gamepad on its event thread. SDL times
 * out a pulse even while the next ray-traced frame is still in flight. */
static bool feedback_active, feedback_paused;

static int32_t feedback_send(SDL_Gamepad* target, int32_t low, int32_t high, int32_t ms) {
    if (!target || (unsigned)low > 65535 || (unsigned)high > 65535 || (unsigned)ms > 1000)
        return 0;
    if (ms && (low || high)) {
        const char* option = SDL_getenv("TENON_RUMBLE");
        if (feedback_paused || (option && !SDL_strcmp(option, "0")))
            return 0;
        if (!SDL_RumbleGamepad(target, (Uint16)low, (Uint16)high, (Uint32)ms))
            return 0;
        feedback_active = true;
    } else if (feedback_active) {
        feedback_active = false;
        SDL_RumbleGamepad(target, 0, 0, 0);
    }
    return 1;
}

static void feedback_focus(SDL_Gamepad* target, bool focused) {
    feedback_paused = !focused;
    if (!focused)
        feedback_send(target, 0, 0, 0);
}
#endif
