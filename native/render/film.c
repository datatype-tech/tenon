#define _POSIX_C_SOURCE 200809L
#include "../film.h"
#include "../render.h"
#include "exr.h"
#include <stdlib.h>
#include <fcntl.h>
#include <unistd.h>
#include <sys/stat.h>

/** The exact size and all offsets must agree before allocating the frame. */
static bool offsets(Scanlines s, uint32_t width, uint32_t height) {
    off_t start = ftello(s.file);
    uint64_t next = (uint64_t)start + 8u * height;
    uint64_t stride = 8 + width * EXR_PIXEL;
    struct stat info;
    if (start < 0 || (!s.writing && (fstat(fileno(s.file), &info) || !S_ISREG(info.st_mode) ||
                                     next + height * stride != (uint64_t)info.st_size)))
        return false;
    for (uint32_t y = 0; y < height; y++, next += stride)
        if (!exact(s, &next, sizeof(next)))
            return false;
    return true;
}

static bool scanline(Scanlines s, uint32_t y, Pixel* row, float* noise, uint32_t w, float* planar) {
    const uint32_t description[] = {y, w * EXR_PIXEL};
    if (!exact(s, description, 8) || (!s.writing && !transfer(s, planar, description[1])))
        return false;
    for (uint32_t x = 0; x < w; ++x) {
        float p[16];
        if (s.writing)
            memcpy(p, row + x, sizeof(p));
        for (uint32_t k = 0; k < 16; ++k) {
            if (s.writing)
                planar[w * k + x] = p[field[k]];
            else
                p[field[k]] = planar[w * k + x];
            if (!(fabsf(p[field[k]]) <= 1e20f))
                return false;
        }
        float* variance = planar + 16 * w + x;
        if (s.writing)
            *variance = noise ? noise[x] : 0;
        if (!(*variance >= 0 && *variance <= 1e20f) || (!noise && *variance != 0))
            return false;
        if (!s.writing && noise)
            noise[x] = *variance;
        if (p[0] < 0 || p[1] < 0 || p[2] < 0 || fabsf(p[4]) > 1.01f || fabsf(p[5]) > 1.01f ||
            fabsf(p[6]) > 1.01f || p[7] < 0 || p[7] > 1.01f || p[8] < 0 || p[9] < 0 || p[10] < 0 ||
            fabsf(p[14]) > 16777216)
            return false;
        if (!s.writing)
            memcpy(row + x, p, sizeof(p));
    }
    return !s.writing || transfer(s, planar, description[1]);
}

static bool analyze(Frame* f) {
    if (!f->variance)
        f->variance = calloc(f->pixel_count, sizeof(float));
    if (!f->variance)
        return false;
    f->scene.options |= FILM_VARIANCE;
    return true;
}

static bool stream(Scanlines s, Frame* f) {
    if (!header(s, f))
        return false;
    uint32_t w = f->scene.width, h = f->scene.height;
    if (!offsets(s, w, h))
        return false;
    bool stats = f->scene.samples * f->scene.aa * f->scene.aa > 1;
    if (!s.writing) {
        f->pixel_count = w * h;
        f->pixels = malloc(f->pixel_count * sizeof(Pixel));
        if (stats && !analyze(f))
            return false;
    } else if (stats && (!(f->scene.options & FILM_VARIANCE) || !f->variance)) {
        return false;
    }
    if (!f->pixels || w * h != f->pixel_count)
        return false;
    float* line = malloc(w * EXR_PIXEL);
    if (!line)
        return false;
    bool ok = true;
    for (uint32_t y = 0; ok && y < h; y++)
        ok = scanline(s, y, f->pixels + y * w, stats ? f->variance + y * w : NULL, w, line);
    free(line);
    return ok && !ferror(s.file);
}

int32_t tenon_film_write(int64_t id, const char* file, int32_t tone, double display_ev,
                         int32_t filter, double grade_ev, double contrast, double saturation,
                         double temperature, double vignette, double bloom, double shutter,
                         int32_t fxaa, int32_t style, int32_t strength) {
    Frame* f = rt_frame(id);
    if (!f || f->completed || !f->pixels || !file || !file[0])
        return 0;
    double settings[] = {grade_ev, contrast, saturation, temperature, vignette, bloom,   display_ev,
                         tone,     filter,   shutter,    fxaa,        style,    strength};
    static_assert(sizeof(settings) == sizeof(f->film), "film metadata layout");
    memcpy(f->film, settings, sizeof(settings));
    size_t size = strlen(file) + sizeof(".XXXXXX");
    char* temp = malloc(size);
    if (!temp)
        return 0;
    snprintf(temp, size, "%s.XXXXXX", file);
    int fd = mkstemp(temp);
    bool ok = false;
    if (fd >= 0) {
        FILE* out = fdopen(fd, "wb");
        if (out) {
            ok = stream((Scanlines){out, true}, f);
            ok = fclose(out) == 0 && ok && link(temp, file) == 0;
        } else {
            close(fd);
        }
        unlink(temp);
    }
    free(temp);
    return ok;
}

int64_t tenon_film_open(const char* file) {
    int fd = file && file[0] ? open(file, O_RDONLY | O_NONBLOCK | O_CLOEXEC) : -1;
    if (fd < 0)
        return 0;
    FILE* in = fdopen(fd, "rb");
    if (!in) {
        close(fd);
        return 0;
    }
    int64_t id = tenon_rt_create(0, -1);
    Frame* f = rt_frame(id);
    bool ok = f && stream((Scanlines){in, false}, f);
    if (fclose(in) || !ok) {
        if (f)
            tenon_rt_destroy(id);
        return 0;
    }
    return id;
}

int32_t tenon_film_scratch(int64_t id) {
    Frame* f = rt_frame(id);
    if (!f || f->completed || !f->pixels)
        return 0;
    if (!f->cpu_filter)
        f->cpu_filter = malloc(f->pixel_count * sizeof(Vec4));
    return f->cpu_filter != NULL;
}

double tenon_film_setting(int64_t id, int32_t channel) {
    Frame* f = rt_frame(id);
    if (!f || (unsigned)channel > 17)
        return NAN;
    Scene* s = &f->scene;
    uint32_t sampling[] = {s->width, s->height, s->samples, s->aa, s->bounces};
    if (channel >= 14)
        return f->film[channel - 5];
    return channel < 9 ? f->film[channel] : sampling[channel - 9];
}

int32_t tenon_film_analyze(int64_t id) {
    Frame* f = rt_frame(id);
    return f && !f->completed && f->pixels && f->pixel_count && analyze(f);
}

int32_t tenon_film_variance(int64_t id, int32_t pixel, double variance) {
    Frame* f = rt_frame(id);
    if (!f || f->completed || !(f->scene.options & FILM_VARIANCE) || !f->variance ||
        (unsigned)pixel >= f->pixel_count || !(variance >= 0 && variance <= 1e20))
        return 0;
    f->variance[pixel] = (float)variance;
    return 1;
}
