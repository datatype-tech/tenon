#define _POSIX_C_SOURCE 200809L
#include "../render.h"
#include "scene.h"
#include "vulkan/generation.h"
#include "../export/snapshot.h"
#include "../export/inspector.h"
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <sys/stat.h>
#include <errno.h>
#include <zlib.h>
#include <limits.h>

/** Keep stb's PNG filtering and chunk layout. Use the system compressor for
 * frame sequences, where the generic built-in encoder dominates export time. */
static unsigned char* deflate_frame(unsigned char* src, int size, int* written, int quality) {
    (void)quality;
    uLongf capacity = compressBound((uLong)size);
    unsigned char* output = malloc(capacity);
    if (!output || compress2(output, &capacity, src, (uLong)size, 3) != Z_OK ||
        capacity > INT_MAX) {
        free(output);
        return NULL;
    }
    *written = (int)capacity;
    return output;
}

#define STBIW_ZLIB_COMPRESS deflate_frame
#define STB_IMAGE_WRITE_IMPLEMENTATION
#define STB_IMAGE_WRITE_STATIC
#include <stb_image_write.h>

static int channels(int pass) {
    static const int sizes[] = {3, 1, 2, 3, 3, 1, 1, 1};
    return pass < 0 || pass > 7 ? 0 : sizes[pass];
}

static Vec4 channel_value(const Pixel* p, int channel) {
    switch (channel) {
    case 0:
        return p->color_depth;
    case 1:
        return (Vec4){p->color_depth.w, 0, 0, 0};
    case 2:
        return (Vec4){p->motion_id.x, p->motion_id.y, 0, 0};
    case 3:
        return p->normal_roughness;
    case 4:
        return p->albedo_distance;
    case 5:
        return (Vec4){p->normal_roughness.w, 0, 0, 0};
    case 6:
        return (Vec4){p->albedo_distance.w, 0, 0, 0};
    default:
        return (Vec4){p->motion_id.z, 0, 0, 0};
    }
}

double tenon_rt_sample(int64_t id, int32_t x, int32_t y, int32_t channel, int32_t component) {
    Frame* f = rt_frame(id);
    if (!f || !f->completed || (!f->pixels && channel) || component < 0 ||
        component >= channels(channel) || (uint32_t)x >= image_width(f, channel) ||
        (uint32_t)y >= image_height(f, channel))
        return NAN;
    size_t offset = y * image_width(f, channel) + x;
    const bool resolved = channel == 0 && f->resolved_width;
    const Vec4* linear = resolved ? rt_resolved(f) : NULL;
    if (resolved && !linear)
        return NAN;
    Vec4 v = resolved ? linear[offset] : channel_value(f->pixels + offset, channel);
    return component == 0 ? v.x : component == 1 ? v.y : v.z;
}

static void write_bytes(void* stream, void* data, int size) {
    fwrite(data, 1, (size_t)size, (FILE*)stream);
}

bool snapshot_png(FILE* output, int w, int h, const uint32_t* pixels) {
    return stbi_write_png_to_func(write_bytes, output, w, h, 4, pixels, w * 4) && !ferror(output);
}

unsigned char* inspector_png(const Frame* f, int* size) {
    if (!screen_host(f))
        return NULL;
    int w = (int)image_width(f, 0);
    return stbi_write_png_to_mem(f->display, w * 3, w, (int)image_height(f, 0), 3, size);
}

static bool write_png(FILE* stream, const Frame* f) {
    int ok = stbi_write_png_to_func(write_bytes, stream, (int)image_width(f, f->display_pass),
                                    (int)image_height(f, f->display_pass), 3, f->display,
                                    (int)image_width(f, f->display_pass) * 3);
    return ok && !ferror(stream);
}

/** PFM uses bottom-up, little-endian floats. Motion occupies R,G of an RGB file. */
static bool write_pfm(FILE* stream, const Frame* f, int pass) {
    int w = (int)image_width(f, pass), h = (int)image_height(f, pass);
    const Vec4* linear = pass == 0 && f->resolved_width ? rt_resolved(f) : NULL;
    if (!pass && f->resolved_width && !linear)
        return false;
    int n = channels(pass) == 1 ? 1 : 3;
    if (fprintf(stream, "%s\n%d %d\n-1.0\n", n == 1 ? "Pf" : "PF", w, h) < 0)
        return false;
    float* row = malloc((size_t)w * n * sizeof(*row));
    if (!row)
        return false;
    bool ok = true;
    for (int y = h - 1; y >= 0 && ok; --y) {
        for (int x = 0; x < w; ++x) {
            Vec4 v = linear ? linear[y * w + x] : channel_value(&f->pixels[y * w + x], pass);
            row[n * x] = v.x;
            if (n == 3) {
                row[n * x + 1] = v.y;
                row[n * x + 2] = v.z;
            }
        }
        ok = fwrite(row, sizeof(*row), (size_t)w * n, stream) == (size_t)w * n;
    }
    free(row);
    return ok;
}

static bool publish(const char* path, const Frame* f, int channel, const uint8_t* rgb, int width,
                    int height) {
    struct stat st;
    if (lstat(path, &st) == 0 && !S_ISREG(st.st_mode))
        return false;
    size_t length = strlen(path) + sizeof(".XXXXXX");
    char* temp = malloc(length);
    if (!temp)
        return false;
    snprintf(temp, length, "%s.XXXXXX", path);
    int fd = mkstemp(temp);
    if (fd < 0) {
        free(temp);
        return false;
    }
    FILE* stream = fdopen(fd, "wb");
    bool ok = false;
    if (stream) {
        if (rgb)
            ok = stbi_write_png_to_func(write_bytes, stream, width, height, 3, rgb, width * 3) &&
                 !ferror(stream);
        else if (strcmp(strrchr(path, '.'), ".pfm") == 0)
            ok = write_pfm(stream, f, channel);
        else
            ok = write_png(stream, f);
        if (fclose(stream) != 0)
            ok = false;
    } else
        close(fd);
    if (ok)
        ok = rename(temp, path) == 0;
    if (!ok)
        unlink(temp);
    free(temp);
    return ok;
}

bool image_write(const Frame* f, const char* path, int channel, double exposure, int tone) {
    if (!f->pixels && (channel || !f->resolved_width))
        return false;
    const char* suffix = strrchr(path, '.');
    if (!suffix || (strcmp(suffix, ".pfm") && strcmp(suffix, ".png")))
        return false;
    if (!strcmp(suffix, ".png") && !screen_ready(f, channel, exposure, tone))
        return false;
    return publish(path, f, channel, NULL, 0, 0);
}

bool generation_png(const char* path, const uint8_t* rgb, int width, int height) {
    return path && rgb && width > 0 && width <= 8192 && height > 0 && height <= 8192 &&
           publish(path, NULL, 0, rgb, width, height);
}

int32_t tenon_rt_save_generated(int64_t id, const char* path) {
#ifdef TENON_NGX
    Frame* frame = rt_frame(id);
    return frame && frame->completed && generation_request(frame, path);
#else
    (void)id;
    (void)path;
    return 0;
#endif
}

int32_t tenon_rt_save(int64_t id, const char* path, int32_t channel, double exposure,
                      int32_t tone) {
    Frame* f = rt_frame(id);
    if (!f || !f->completed || !path || !path[0] || channel < 0 || channel > 7 ||
        !(exposure >= -30 && exposure <= 30) || tone < 0 || tone > 3)
        return 0;
    return image_write(f, path, channel, exposure, tone);
}
