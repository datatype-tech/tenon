#include "text_sdl.h"
#include "../platform.h"
#include "../render/scene.h"
#include "input.h"
#include <stdio.h>
#include <stdlib.h>
#include <math.h>
#include <string.h>

static SDL_Window* window;
static char* caption;
static SDL_Surface* source;
static uint8_t* pixels;
static bool initialized, has_image;

bool window_active(void) {
    return window != NULL;
}

int32_t tenon_platform_base_byte(int32_t offset) {
    const char* path = SDL_GetBasePath();
    if (!path || offset < 0 || (size_t)offset >= strlen(path))
        return -1;
    return (unsigned char)path[offset];
}

int32_t tenon_platform_resize(int32_t width, int32_t height) {
    return window && width > 0 && height > 0 && SDL_SetWindowSize(window, width, height);
}

void tenon_platform_hold(int64_t frames) {
    if (!window)
        return;
    if (frames < 0) {
        if (caption)
            SDL_SetWindowTitle(window, caption);
        SDL_free(caption);
        caption = NULL;
        return;
    }
    if (!caption)
        caption = SDL_strdup(SDL_GetWindowTitle(window));
    char* text = NULL;
    if (caption && SDL_asprintf(&text, "%s  |  #%lld  HOLD", caption, (long long)frames) >= 0) {
        SDL_SetWindowTitle(window, text);
        SDL_free(text);
    }
}

void tenon_platform_close(void) {
    if (!initialized)
        return;
    tenon_platform_writing(0, 0, 0, 0);
    input_reset();
    SDL_DestroySurface(source);
    SDL_free(caption);
    caption = NULL;
    SDL_DestroyWindow(window);
    free(pixels);
    pixels = NULL;
    has_image = false;
    source = NULL;
    window = NULL;
    SDL_QuitSubSystem(SDL_INIT_VIDEO | SDL_INIT_GAMEPAD);
    initialized = false;
}

int32_t tenon_platform_open(int32_t width, int32_t height, const char* title) {
    if (initialized || !title || width <= 0 || height <= 0 || width > 8192 || height > 8192 ||
        (int64_t)width * height > 33177600)
        return 0;
    initialized = SDL_InitSubSystem(SDL_INIT_VIDEO | SDL_INIT_GAMEPAD);
    if (initialized)
        window = SDL_CreateWindow(title, width, height, SDL_WINDOW_RESIZABLE);
    if (window)
        pixels = malloc((size_t)width * height * 3);
    if (pixels)
        source = SDL_CreateSurfaceFrom(width, height, SDL_PIXELFORMAT_RGB24, pixels, width * 3);
    if (!source) {
        fprintf(stderr, "Tenon SDL: %s\n", SDL_GetError());
        tenon_platform_close();
        return 0;
    }
    input_connect();
    return 1;
}

static bool same_pixels(SDL_Surface* surface) {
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

static SDL_Rect viewport(const SDL_Surface* dst) {
    float factor = fminf((float)dst->w / source->w, (float)dst->h / source->h);
    int w = (int)roundf(source->w * factor), h = (int)roundf(source->h * factor);
    return (SDL_Rect){(dst->w - w) / 2, (dst->h - h) / 2, w, h};
}

SDL_Window* text_viewport(SDL_Rect* rect) {
    SDL_Surface size = {0};
    if (!window || !source || !SDL_GetWindowSize(window, &size.w, &size.h))
        return NULL;
    *rect = viewport(&size);
    return window;
}

double tenon_platform_pointer(int32_t axis) {
    int w, h;
    if (!window || !source || (unsigned)axis > 3 || !SDL_GetWindowSize(window, &w, &h) || w < 1 ||
        h < 1)
        return -1;
    SDL_Surface* dst = SDL_GetWindowSurface(window);
    if (!dst)
        return -1;
    SDL_Rect r = viewport(dst);
    const int start = axis >= 2 ? 6 : 0;
    double x = tenon_platform_axis(1, start) * dst->w / w - r.x;
    double y = tenon_platform_axis(1, start + 1) * dst->h / h - r.y;
    if (!(x >= 0 && x < r.w && y >= 0 && y < r.h))
        return -1;
    return (axis & 1) ? y * source->h / r.h : x * source->w / r.w;
}

bool window_refresh(bool verify) {
    if (!has_image)
        return true;
    // SDL invalidates the window surface on resize. Always acquire the current one.
    SDL_Surface* dst = SDL_GetWindowSurface(window);
    if (!dst)
        return 0;
    SDL_Rect region = viewport(dst);
    int w = region.w, h = region.h;
    if ((dst->w != w || dst->h != h) && !SDL_FillSurfaceRect(dst, NULL, 0))
        return 0;
    if (!SDL_BlitSurfaceScaled(source, NULL, dst, &region, SDL_SCALEMODE_LINEAR))
        return 0;
    if (verify && !same_pixels(dst))
        return 0;
    return SDL_UpdateWindowSurface(window);
}

int32_t tenon_platform_present(int64_t id, int32_t channel, double exposure, int32_t tone,
                               int32_t verify) {
    const Frame* f = rt_frame(id);
    if (!window || !source || !f || !f->completed ||
        image_width(f, channel) != (uint32_t)source->w ||
        image_height(f, channel) != (uint32_t)source->h || channel < 0 || channel > 7 ||
        !(exposure >= -30 && exposure <= 30) || tone < 0 || tone > 3)
        return 0;
    if (!screen_ready(f, channel, exposure, tone))
        return 0;
    memcpy(pixels, f->display, 3 * f->display_count);
    has_image = true;
    return window_refresh(verify != 0);
}
