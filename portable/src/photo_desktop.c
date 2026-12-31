#ifndef __wasm__
#include "photo.h"
#include "review.h"
#include "desktop.h"
#include "workers.h"
#include <stdio.h>
#include <fcntl.h>
#include <time.h>
#ifdef _WIN32
#include <io.h>
#else
#include <unistd.h>
#endif
#define STB_IMAGE_WRITE_STATIC
#define STB_IMAGE_WRITE_IMPLEMENTATION
#include <stb_image_write.h>

/** A capture during play must leave the screen and any retained display inputs untouched. */
unsigned char* port_encode_frame(const uint32_t* pixels, bool rgba, int* size) {
    size_t n = (size_t)screen.width * screen.height;
    uint32_t* copy = malloc(n * sizeof(*copy));
    if (!pixels || !copy) {
        free(copy);
        return NULL;
    }
    for (size_t i = 0; i < n; ++i) {
        uint32_t p = pixels[i];
        copy[i] =
            rgba ? (p | 0xff000000u) : (p & 0xff00ff00u) | ((p & 255) << 16) | ((p >> 16) & 255);
    }
    unsigned char* data = stbi_write_png_to_mem((const unsigned char*)copy, screen.width * 4,
                                                screen.width, screen.height, 4, size);
    free(copy);
    return data;
}

uint32_t port_png_crc(unsigned char* data, int length) {
    return stbiw__crc32(data, length);
}

int port_frame_png(const char* path) {
    int n = screen.width * screen.height;
    for (int i = 0; i < n; ++i) {
        uint32_t p = screen.pixels[i];
        screen.pixels[i] = (p & 0xff00ff00) | ((p & 255) << 16) | ((p >> 16) & 255);
    }
    return stbi_write_png(path, screen.width, screen.height, 4, screen.pixels, screen.width * 4);
}

static void store(void* stream, void* data, int size) {
    fwrite(data, 1, (size_t)size, stream);
}

/** Never truncate a previous photograph. The generated name is also
 * printed for launches from a terminal or the project runner. */
static int save_photo(const char* file, uint32_t* pixels, int width, int height) {
#ifdef _WIN32
    int fd = _open(file, _O_CREAT | _O_EXCL | _O_WRONLY | _O_BINARY, 0600);
#else
    int fd = open(file, O_CREAT | O_EXCL | O_WRONLY, 0644);
#endif
    if (fd < 0)
        return 0;
    FILE* fp = fdopen(fd, "wb");
    int ok = 0;
    if (fp) {
        ok = stbi_write_png_to_func(store, fp, width, height, 4, pixels, width * 4);
        ok = ok && !ferror(fp);
        ok = !fclose(fp) && ok;
    } else
        close(fd);
    if (!ok)
        remove(file);
    return ok;
}
int port_shoot(int samples, const char* path) {
    static unsigned serial;
    char name[96], caption[240];
    if (!path) {
        snprintf(name, sizeof name, "tenon-photo-%lld-%u.png", (long long)time(NULL), ++serial);
        path = name;
    }
    if (!headless)
        port_caption("Tenon  |  Preparing ray-traced photograph...");
    PhotoSettings lens = photo_settings;
    if (!lens.width)
        lens.width = screen.width;
    lens.height = (lens.width * screen.height + screen.width / 2) / screen.width;
    if (lens.height < 90 || lens.height > 2160) {
        fputs("Tenon: photo height must be between 90 and 2160 at this aspect ratio\n", stderr);
        if (!headless)
            port_caption("Tenon  |  Invalid photograph dimensions");
        return 0;
    }
    if (!lens.bounces)
        lens.bounces = 3;
    uint32_t* pixels = screen.hardware ? vk_photo_begin(samples, lens) : NULL;
    const bool gpu = pixels != NULL;
    if (!gpu) {
        if (renderer == 2) {
            fputs("Tenon: requested Vulkan photography unavailable\n", stderr);
            if (!headless)
                port_caption("Tenon  |  Vulkan photography unavailable");
            return 0;
        }
        if (screen.hardware)
            fputs("Tenon: Vulkan photography unavailable, using CPU rays\n", stderr);
        pixels = port_photo_begin(samples, lens.ev, lens.focus, lens.aperture);
    }
    void (*release)(void) = gpu ? vk_photo_end : port_photo_end;
    if (!pixels) {
        if (!headless)
            port_caption("Tenon  |  Cannot allocate photograph");
        return 0;
    }
    if (!gpu)
        port_workers();
    int progress = 0;
    double last = -1;
    while (progress < 1000) {
        progress = gpu ? vk_photo_work() : port_photo_work(headless ? 1024 : 32);
        if (progress < 0) {
            fputs("Tenon: photo dispatch failed\n", stderr);
            release();
            return 0;
        }
        if (!headless) {
            if (port_seconds() - last > .08) {
                snprintf(caption, sizeof caption, "Tenon  |  Ray tracing  %.1f%%  |  F8 to cancel",
                         progress * .1);
                port_caption(caption);
                last = port_seconds();
            }
            port_poll();
            int keys = input.edge;
            input.edge = 0;
            if (!input.running || (keys & (PHOTO_KEY | EXIT_KEY))) {
                release();
                if (input.running)
                    port_caption("Tenon  |  Photo cancelled");
                return 0;
            }
        }
    }
    int ok = save_photo(path, pixels, lens.width, lens.height);
    release();
    if (!headless) {
        snprintf(caption, sizeof caption, "Tenon  |  %s  %s", ok ? "Saved" : "Cannot save", path);
        port_caption(caption);
    }
    if (ok)
        printf("Tenon photo | %d spp | %dx%d | %s | %s\n", samples, lens.width, lens.height,
               gpu ? "Vulkan path tracing" : "CPU ray tracing", path);
    else
        fprintf(stderr, "Tenon: cannot create a new photo at %s\n", path);
    return ok;
}
#endif
