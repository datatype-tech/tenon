#include "input.h"
#include <math.h>
#include <string.h>

static bool same_pixels(SDL_Surface* source, SDL_Surface* surface) {
    if (source->w != surface->w || source->h != surface->h)
        return false;
    SDL_Surface* rgb = SDL_ConvertSurface(surface, SDL_PIXELFORMAT_RGB24);
    if (!rgb)
        return false;
    bool matches = true;
    for (int y = 0; y < source->h && matches; ++y) {
        uint8_t* src = (uint8_t*)source->pixels + y * source->pitch;
        uint8_t* dst = (uint8_t*)rgb->pixels + y * rgb->pitch;
        matches = memcmp(src, dst, 3 * source->w) == 0;
    }
    SDL_DestroySurface(rgb);
    return matches;
}

SDL_Rect window_viewport(const SDL_Surface* source, const SDL_Surface* dst) {
    float factor = fminf((float)dst->w / source->w, (float)dst->h / source->h);
    int w = (int)roundf(source->w * factor), h = (int)roundf(source->h * factor);
    return (SDL_Rect){(dst->w - w) / 2, (dst->h - h) / 2, w, h};
}

bool window_blit(SDL_Window* window, SDL_Surface* source, bool verify) {
    /** SDL invalidates the window surface on resize. Always acquire the current one. */
    SDL_Surface* dst = SDL_GetWindowSurface(window);
    if (!dst)
        return 0;
    SDL_Rect region = window_viewport(source, dst);
    int w = region.w, h = region.h;
    if ((dst->w != w || dst->h != h) && !SDL_FillSurfaceRect(dst, NULL, 0))
        return 0;
    if (!SDL_BlitSurfaceScaled(source, NULL, dst, &region, SDL_SCALEMODE_LINEAR))
        return 0;
    if (verify && !same_pixels(source, dst))
        return 0;
    return SDL_UpdateWindowSurface(window);
}
