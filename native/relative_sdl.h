#ifndef TENON_RELATIVE_SDL_H
#define TENON_RELATIVE_SDL_H
#include <SDL3/SDL.h>
#include "relative.h"

static inline void relative_leave(Relative* p, SDL_Window* window) {
    if (p->locked && window)
        SDL_SetWindowRelativeMouseMode(window, false);
    relative_mode(p, false);
}
/** A failed request (embedded window, touch emulation) leaves drag enabled.
 * Escape releases a captured pointer and only the next press can quit. */
static inline bool relative_event(Relative* p, const SDL_Event* e, bool enabled, SDL_Window* window,
                                  int width, int height) {
    if (e->type == SDL_EVENT_WINDOW_FOCUS_LOST) {
        relative_leave(p, SDL_GetWindowFromID(e->window.windowID));
    } else if (p->locked && e->type == SDL_EVENT_KEY_DOWN &&
               e->key.scancode == SDL_SCANCODE_ESCAPE) {
        relative_leave(p, window);
        return true;
    } else if (p->locked && e->type == SDL_EVENT_MOUSE_MOTION) {
        relative_move(p, e->motion.xrel, e->motion.yrel, width, height);
        return true;
    } else if (enabled && !p->locked && window && e->type == SDL_EVENT_MOUSE_BUTTON_DOWN &&
               e->button.button == SDL_BUTTON_LEFT && e->button.which != SDL_TOUCH_MOUSEID &&
               e->button.clicks == 2 && SDL_SetWindowRelativeMouseMode(window, true)) {
        relative_mode(p, true);
    }
    return false;
}
#endif
