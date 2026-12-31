#include "inspector.h"
#include <math.h>
#include <stdlib.h>
#include <string.h>
#include <zlib.h>

static const unsigned char shell[] = {
#include "inspector.inc"
};

bool inspector_start(FILE* out) {
    return fwrite(shell, 1, sizeof shell, out) == sizeof shell &&
           fputs("<script type=\"application/json\" id=\"timings\">[", out) >= 0;
}

/** Write the Bid JSON directly, escaping markup even inside user-provided
 * object names, properties and strings containing a closing script tag. */
bool inspector_json(FILE* out, const char* data) {
    const char* p;
    while ((p = strchr(data, '<')) != NULL) {
        size_t n = (size_t)(p - data);
        if (fwrite(data, 1, n, out) != n || fputs("\\u003c", out) < 0)
            return false;
        data = p + 1;
    }
    return fputs(data, out) >= 0;
}

static bool base64(FILE* out, const unsigned char* src, size_t n) {
    static const char chars[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    char line[4096];
    size_t k = 0;
    for (size_t i = 0; i < n; i += 3) {
        unsigned code = (unsigned)src[i] << 16;
        if (i + 1 < n)
            code |= (unsigned)src[i + 1] << 8;
        if (i + 2 < n)
            code |= src[i + 2];
        line[k++] = chars[code >> 18];
        line[k++] = chars[(code >> 12) & 63];
        line[k++] = i + 1 < n ? chars[(code >> 6) & 63] : '=';
        line[k++] = i + 2 < n ? chars[code & 63] : '=';
        if (k == sizeof line) {
            if (fwrite(line, 1, k, out) != k)
                return false;
            k = 0;
        }
    }
    return fwrite(line, 1, k, out) == k;
}

/** Little-endian, tightly packed for DataView in the offline viewer. Object
 * and forward depth are exact. The other AOVs are display approximations. */
typedef struct {
    uint32_t object;
    float depth;
    uint8_t normal[3], roughness, color[3], reserved;
    int16_t motion[2];
} Sample;
static_assert(sizeof(Sample) == 20, "inspector sample stride");

static uint8_t unorm(float v) {
    return (uint8_t)roundf(fminf(1, fmaxf(v, 0)) * 255);
}
static int16_t motion(float v) {
    return (int16_t)roundf(fminf(32767, fmaxf(-32768, v * 16)));
}

static bool layers(FILE* out, const Frame* f) {
    const size_t w = f->scene.width, h = f->scene.height;
    /** At most one 2048 x 1152 equivalent map. Keep the displayed PNG at
     * native output resolution even for a supersampled 4K or 8K render. */
    const double ratio = fmin(1.0, sqrt(2359296.0 / (w * h)));
    size_t cols = (size_t)fmax(1, w * ratio), rows = (size_t)fmax(1, h * ratio);
    size_t bytes = rows * cols * sizeof(Sample);
    Sample* samples = malloc(bytes);
    if (!samples)
        return false;
    for (size_t y = 0; y < rows; ++y) {
        size_t row = (2 * y + 1) * h / (2 * rows);
        for (size_t x = 0; x < cols; ++x) {
            const Pixel* p = f->pixels + row * w + (2 * x + 1) * w / (2 * cols);
            Vec4 n = p->normal_roughness, a = p->albedo_distance, m = p->motion_id;
            samples[y * cols + x] = (Sample){
                .object = m.z >= 0 && m.z < 4294967296.0f ? (uint32_t)m.z : 0,
                .depth = p->color_depth.w,
                .normal = {unorm(.5f + .5f * n.x), unorm(.5f + .5f * n.y), unorm(.5f + .5f * n.z)},
                .roughness = unorm(n.w),
                .color = {unorm(a.x), unorm(a.y), unorm(a.z)},
                .motion = {motion(m.x), motion(m.y)}};
        }
    }
    uLongf len = compressBound(bytes);
    unsigned char* block = malloc(len);
    bool ok = block && compress2(block, &len, (Bytef*)samples, bytes, 4) == Z_OK;
    free(samples);
    if (ok)
        ok = fprintf(out,
                     "<script type=\"application/octet-stream\" id=\"layers\" data-w=\"%zu\" "
                     "data-h=\"%zu\">",
                     cols, rows) > 0 &&
             base64(out, block, len);
    free(block);
    return ok;
}

bool inspector_frame(FILE* out, const Frame* f) {
    if (!f->display_ready || f->display_pass || !f->pixels || !f->completed)
        return false;
    int size = 0;
    unsigned char* png = inspector_png(f, &size);
    if (!png)
        return false;
    bool ok =
        fputs("]</script><script type=\"application/octet-stream\" id=\"beauty\">", out) >= 0 &&
        base64(out, png, (size_t)size) && fputs("</script>", out) >= 0;
    free(png);
    return ok && layers(out, f) &&
           fputs("</script><script type=\"application/json\" id=\"snapshot\">", out) >= 0;
}
