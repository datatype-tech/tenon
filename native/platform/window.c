#include "text_sdl.h"
#include "../platform.h"
#include "../render/scene.h"
#include "input.h"
#ifdef TENON_PRESENT
#include "../render/vulkan/present.h"
#endif
#ifdef TENON_NGX
#include "../render/vulkan/generation.h"
#endif
#include <stdio.h>
#include <stdlib.h>
#include <math.h>
#include <string.h>

static SDL_Window* window;
static char* caption;
static SDL_Surface* source;
static uint8_t* pixels;
static bool initialized, has_image, direct, device_image;

bool window_prepare_input(void) {
#ifdef TENON_PRESENT
    return !direct || present_input();
#else
    return true;
#endif
}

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
#ifdef TENON_PRESENT
    if (direct)
        present_close();
#endif
    direct = false;
    SDL_DestroySurface(source);
    SDL_free(caption);
    caption = NULL;
    SDL_DestroyWindow(window);
    free(pixels);
    pixels = NULL;
    has_image = device_image = false;
    source = NULL;
    window = NULL;
    SDL_QuitSubSystem(SDL_INIT_VIDEO | SDL_INIT_GAMEPAD);
    initialized = false;
}

static int open_window(int32_t width, int32_t height, const char* title, bool vulkan) {
    if (initialized || !title || width <= 0 || height <= 0 || width > 8192 || height > 8192 ||
        (int64_t)width * height > 33177600)
        return 0;
    direct = vulkan;
    initialized = SDL_InitSubSystem(SDL_INIT_VIDEO | SDL_INIT_GAMEPAD);
    if (initialized)
        window = SDL_CreateWindow(title, width, height,
                                  SDL_WINDOW_RESIZABLE | (vulkan ? SDL_WINDOW_VULKAN : 0));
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

int32_t tenon_platform_open(int32_t width, int32_t height, const char* title) {
    return open_window(width, height, title, false);
}

int32_t tenon_platform_vulkan(int32_t width, int32_t height, const char* title, int32_t latency) {
#ifdef TENON_PRESENT
    if ((unsigned)latency > 3 || !open_window(width, height, title, true))
        return 0;
    present_prepare(window, width, height, latency);
    return 1;
#else
    return 0;
#endif
}

SDL_Window* text_viewport(SDL_Rect* rect) {
    SDL_Surface size = {0};
    if (!window || !source || !SDL_GetWindowSize(window, &size.w, &size.h))
        return NULL;
    *rect = window_viewport(source, &size);
    return window;
}

double tenon_platform_pointer(int32_t axis) {
    int w, h;
    if (!window || !source || (unsigned)axis > 3 || !SDL_GetWindowSize(window, &w, &h) || w < 1 ||
        h < 1)
        return -1;
    SDL_Surface size = {0};
    if (!SDL_GetWindowSizeInPixels(window, &size.w, &size.h))
        return -1;
    SDL_Surface* dst = &size;
    SDL_Rect r = window_viewport(source, dst);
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
#ifdef TENON_PRESENT
    if (direct)
        return !verify && present_pixels(device_image ? NULL : pixels, true);
#endif
    return window_blit(window, source, verify);
}

int32_t tenon_platform_present_device(int64_t id, double exposure, int32_t tone) {
#ifdef TENON_PRESENT
    if (direct && window && source) {
        int code = present_device_frame(rt_frame(id), exposure, tone);
        if (code == 1)
            has_image = device_image = true;
        return code;
    }
#endif
    return 2;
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
#ifdef TENON_NGX
    bool shown = false;
    if (channel == 0 && !verify && !generation_present(f, pixels, window_refresh, &shown))
        return 0;
#endif
    device_image = false;
    memcpy(pixels, f->display, 3 * f->display_count);
    has_image = true;
#ifdef TENON_NGX
    if (shown)
        return 1;
#endif
#ifdef TENON_PRESENT
    if (direct)
        return !verify && present_enabled(f->gpu) && present_pixels(pixels, false);
#endif
    return window_refresh(verify != 0);
}
