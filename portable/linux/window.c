#include "text_sdl.h"
#include "gl_device.h"
#include <SDL3/SDL.h>

static SDL_Window* window;
static SDL_GLContext gl;
static SDL_Surface* image;

static bool gpu(const char* title, SDL_WindowFlags flags) {
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_MAJOR_VERSION, 3);
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_MINOR_VERSION, 3);
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_PROFILE_MASK, SDL_GL_CONTEXT_PROFILE_CORE);
    SDL_GL_SetAttribute(SDL_GL_DEPTH_SIZE, 24);
    SDL_GL_SetAttribute(SDL_GL_DOUBLEBUFFER, 1);
    window = SDL_CreateWindow(title, screen.width, screen.height, flags | SDL_WINDOW_OPENGL);
    if (!window)
        return false;
    gl = SDL_GL_CreateContext(window);
    if (gl && port_gl_pipeline()) {
        screen.hardware = true;
        SDL_GL_SetSwapInterval(1);
        printf("Tenon | OpenGL %s | %s\n", glGetString(GL_VERSION), glGetString(GL_RENDERER));
        return true;
    }
    SDL_GL_DestroyContext(gl);
    SDL_DestroyWindow(window);
    gl = NULL;
    window = NULL;
    return false;
}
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
bool port_swap(void) {
    return SDL_GL_SwapWindow(window);
}
bool port_open_window(const char* title) {
    if (!SDL_Init(SDL_INIT_VIDEO))
        return false;
    SDL_InitSubSystem(SDL_INIT_GAMEPAD);
    SDL_WindowFlags flags = SDL_WINDOW_RESIZABLE | SDL_WINDOW_HIGH_PIXEL_DENSITY;
    if (input.fullscreen)
        flags |= SDL_WINDOW_FULLSCREEN;
    if (renderer != 1 && gpu(title, flags))
        return true;
    if (renderer == 2)
        return false;
    window = SDL_CreateWindow(title, screen.width, screen.height, flags);
    image = SDL_CreateSurfaceFrom(screen.width, screen.height, SDL_PIXELFORMAT_ARGB8888,
                                  screen.pixels, screen.width * 4);
    return window && image;
}
bool port_present(void) {
    if (SDL_GetWindowFlags(window) & SDL_WINDOW_MINIMIZED)
        return true;
    Box2 b = port_bounds();
    if (screen.hardware)
        return port_gl_present(b, port_wants_capture());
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
    if (gl)
        SDL_GL_DestroyContext(gl);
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
