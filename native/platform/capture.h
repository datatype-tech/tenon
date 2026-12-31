#ifndef TENON_PLATFORM_CAPTURE_H
#define TENON_PLATFORM_CAPTURE_H
#include "../relative_sdl.h"

static bool dual;
static Relative view;
static int view_width, view_height;

/** Enable gestures only while the game owns the mouse. Querying never starts
 * a capture, and there is no window side effect during headless simulation. */
int32_t tenon_platform_look(int32_t mode) {
    if (mode == 0 || mode == 1) {
        dual = mode != 0;
        if (!dual && view.locked)
            relative_leave(&view, SDL_GetKeyboardFocus());
    }
    return view.locked + 2 * view.cancel;
}

static void clear_view(void) {
    if (view.locked)
        relative_leave(&view, SDL_GetKeyboardFocus());
    view = (Relative){0};
    dual = false;
}
static void view_frame(void) {
    relative_frame(&view);
    SDL_Window* window = SDL_GetKeyboardFocus();
    if (view.locked && (!window || text_active()))
        relative_leave(&view, window);
    if (dual && window)
        SDL_GetWindowSize(window, &view_width, &view_height);
}
static bool view_event(const SDL_Event* e) {
    return dual && relative_event(&view, e, !text_active(), SDL_GetKeyboardFocus(), view_width,
                                  view_height);
}
#endif
