#include "text_sdl.h"
#include "desktop.h"
#include <SDL3/SDL.h>
#include <SDL3/SDL_vulkan.h>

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
Box2 port_client_area(void) {
    Box2 area = {0};
    SDL_GetWindowSizeInPixels(window, &area.w, &area.h);
    return area;
}
static bool bind_screen(void) {
    if (image && image->pixels == screen.pixels && image->w == screen.width &&
        image->h == screen.height)
        return true;
    if (image)
        SDL_DestroySurface(image);
    image = SDL_CreateSurfaceFrom(screen.width, screen.height, SDL_PIXELFORMAT_ARGB8888,
                                  screen.pixels, screen.width * 4);
    return image != NULL;
}
bool port_open_window(const char* title) {
    if (!SDL_Init(SDL_INIT_VIDEO))
        return false;
    SDL_InitSubSystem(SDL_INIT_GAMEPAD);
    SDL_WindowFlags flags = SDL_WINDOW_RESIZABLE | SDL_WINDOW_HIGH_PIXEL_DENSITY;
    if (port_vulkan_window)
        flags |= SDL_WINDOW_VULKAN;
    if (input.fullscreen)
        flags |= SDL_WINDOW_FULLSCREEN;
    SDL_Rect work = {0};
    SDL_GetDisplayUsableBounds(SDL_GetPrimaryDisplay(), &work);
    Box2 opening = port_window_size(work.w, work.h);
    window = SDL_CreateWindow(title, opening.w, opening.h, flags);
    if (window && (port_vulkan_window || bind_screen()))
        return true;
    port_close_window();
    return false;
}
const char* const* port_window_extensions(unsigned* count) {
    return SDL_Vulkan_GetInstanceExtensions(count);
}
bool port_window_surface(void* instance, void* surface) {
    return SDL_Vulkan_CreateSurface(window, (VkInstance)instance, NULL, (VkSurfaceKHR*)surface);
}
bool port_surface_show(void) {
    if (SDL_GetWindowFlags(window) & SDL_WINDOW_MINIMIZED)
        return true;
    Box2 b = port_bounds();
    SDL_Surface* dest = SDL_GetWindowSurface(window);
    SDL_Rect rect = {b.x, b.y, b.w, b.h};
    return dest && bind_screen() && SDL_FillSurfaceRect(dest, NULL, 0) &&
           SDL_BlitSurfaceScaled(image, NULL, dest, &rect, SDL_SCALEMODE_LINEAR) &&
           SDL_UpdateWindowSurface(window);
}
unsigned port_display_rate(void) {
    const SDL_DisplayMode* mode =
        window ? SDL_GetCurrentDisplayMode(SDL_GetDisplayForWindow(window)) : NULL;
    float hz = mode ? mode->refresh_rate : 0;
    return hz >= 30 && hz <= 1000 ? (unsigned)(hz + .5f) : 60;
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
    image = NULL;
    window = NULL;
    SDL_Quit();
}
double port_seconds(void) {
    return SDL_GetTicksNS() * 1e-9;
}
void port_idle(void) {
    SDL_Delay(1);
}
