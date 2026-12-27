#ifndef __wasm__
#include "photo.h"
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

int photo_samples;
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

// Never truncate a previous photograph. The generated name is also
// printed for launches from a terminal or the project runner.
static int save_photo(const char* file, uint32_t* pixels) {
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
        ok = stbi_write_png_to_func(store, fp, screen.width, screen.height, 4, pixels,
                                    screen.width * 4);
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
    uint32_t* pixels = port_photo_begin(samples, 0, 0, -1);
    if (!pixels) {
        if (!headless)
            port_caption("Tenon  |  Cannot allocate photograph");
        return 0;
    }
    port_workers();
    int progress = 0;
    double last = -1;
    while (progress < 1000) {
        progress = port_photo_work(headless ? 1024 : 32);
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
                port_photo_end();
                if (input.running)
                    port_caption("Tenon  |  Photo cancelled");
                return 0;
            }
        }
    }
    int ok = save_photo(path, pixels);
    port_photo_end();
    if (!headless) {
        snprintf(caption, sizeof caption, "Tenon  |  %s  %s", ok ? "Saved" : "Cannot save", path);
        port_caption(caption);
    }
    if (ok)
        printf("Tenon photo | %d spp | %dx%d | %s\n", samples, screen.width, screen.height, path);
    else
        fprintf(stderr, "Tenon: cannot create a new photo at %s\n", path);
    return ok;
}
#endif
