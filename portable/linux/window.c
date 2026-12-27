#include "text_sdl.h"
#include "desktop.h"
#include <SDL3/SDL.h>

static SDL_Window* window;
static SDL_Surface* image;

SDL_Window* port_window(void) {
    return window;
}
SDL_Window* text_viewport(SDL_Rect* rect) {
    int w, h;
    if (!window || !SDL_GetWindowSize(window, &w, &h))
        return NULL;
    Box2 b = port_letterbox(w, h);
    *rect = (SDL_Rect){b.x, b.y, b.w, b.h};
    return window;
}
Box2 port_bounds(void) {
    int w = 0, h = 0;
    SDL_GetWindowSizeInPixels(window, &w, &h);
    return port_letterbox(w, h);
}
bool port_open_window(const char* title) {
    if (!SDL_Init(SDL_INIT_VIDEO))
        return false;
    SDL_InitSubSystem(SDL_INIT_GAMEPAD);
    SDL_WindowFlags flags = SDL_WINDOW_RESIZABLE | SDL_WINDOW_HIGH_PIXEL_DENSITY;
    if (input.fullscreen)
        flags |= SDL_WINDOW_FULLSCREEN;
    window = SDL_CreateWindow(title, screen.width, screen.height, flags);
    image = SDL_CreateSurfaceFrom(screen.width, screen.height, SDL_PIXELFORMAT_ARGB8888,
                                  screen.pixels, screen.width * 4);
    return window && image;
}
bool port_present(void) {
    if (SDL_GetWindowFlags(window) & SDL_WINDOW_MINIMIZED)
        return true;
    Box2 b = port_bounds();
    SDL_Surface* dest = SDL_GetWindowSurface(window);
    SDL_Rect rect = {b.x, b.y, b.w, b.h};
    return dest && SDL_FillSurfaceRect(dest, NULL, 0) &&
           SDL_BlitSurfaceScaled(image, NULL, dest, &rect, SDL_SCALEMODE_LINEAR) &&
           SDL_UpdateWindowSurface(window);
}
void port_close_pad(void);
void port_caption(const char* title) {
    SDL_SetWindowTitle(window, title);
}
void port_close_window(void) {
    tenon_platform_writing(0, 0, 0, 0);
    port_close_pad();
    SDL_DestroySurface(image);
    SDL_DestroyWindow(window);
    SDL_Quit();
}
double port_seconds(void) {
    return SDL_GetTicksNS() * 1e-9;
}
void port_idle(void) {
    SDL_Delay(1);
}
