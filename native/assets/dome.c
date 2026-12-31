#include "atlas.h"
#include <math.h>
#include <stdlib.h>
#include <string.h>

static const double pi = 3.141592653589793;
enum { ONE = 1 << 24 };

/** The exponent is shared by the three linear channels. Filtering must happen
 * after decoding so an isolated light survives a change of mip level. */
static uint32_t rgbe(const float* rgb) {
    float peak = fmaxf(rgb[0], fmaxf(rgb[1], rgb[2]));
    if (peak < 1e-20f)
        return 0;
    int e;
    float scale = frexpf(peak, &e) * 256 / peak;
    return (uint32_t)(e + 128) << 24 | (uint32_t)(rgb[2] * scale) << 16 |
           (uint32_t)(rgb[1] * scale) << 8 | (uint32_t)(rgb[0] * scale);
}

static unsigned mips(uint32_t* map, int w, int h) {
    unsigned level = 0;
    while (w > 1 || h > 1) {
        int nw = (w + 1) / 2, nh = (h + 1) / 2;
        uint32_t* dst = map + w * h;
        for (int y = 0; y < nh; y++) {
            for (int x = 0; x < nw; x++) {
                float rgb[3] = {0}, total = 0;
                for (int j = y * 2; j < h && j < y * 2 + 2; j++) {
                    float weight = (float)sin((j + 0.5) * pi / h);
                    for (int i = x * 2; i < w && i < x * 2 + 2; i++) {
                        uint32_t v = map[j * w + i];
                        float f = ldexpf(weight, (int)(v >> 24) - 136);
                        for (int k = 0; k < 3; k++)
                            rgb[k] += f * (((v >> (k * 8)) & 255) + 0.5f);
                        total += weight;
                    }
                }
                for (int k = 0; k < 3; k++)
                    rgb[k] /= total;
                dst[y * nw + x] = rgbe(rgb);
            }
        }
        map = dst;
        w = nw;
        h = nh;
        level++;
    }
    return level;
}

static void cumulative(uint32_t* dst, const double* weights, int n, double total) {
    double sum = 0;
    for (int i = 0; i < n; i++) {
        sum += weights[i];
        dst[i] = (uint32_t)(ONE * (total > 0 ? sum / total : (double)(i + 1) / n) + 0.5);
    }
    dst[n - 1] = ONE;
}

/** Project the dome into real spherical harmonics. Fold the cosine kernel
 * and Lambertian 1/pi into each band for a fast diffuse preview. For path
 * tracing, tabulate the marginal latitude and conditional longitude CDFs. */
static bool project(Dome* d, uint32_t* base, const float* rgb, int w, int h) {
    double sh[9][3] = {{0}}, total = 0;
    double* rows = malloc((h + w * 3) * sizeof(double));
    if (!rows)
        return false;
    double *cols = rows + h, *sx = cols + w, *sz = sx + w;
    for (int i = 0; i < w; i++) {
        double a = ((i + 0.5) / w - 0.5) * 2 * pi;
        sx[i] = sin(a);
        sz[i] = -cos(a);
    }
    for (int j = 0; j < h; j++) {
        double t = pi * (j + 0.5) / h, y = cos(t), r = sin(t);
        double area = r * sin(pi / (2 * h)) / w;
        rows[j] = 0;
        for (int i = 0; i < w; i++) {
            double x = sx[i] * r, z = sz[i] * r;
            double b[9] = {1,
                           2 * x,
                           2 * y,
                           2 * z,
                           3.75 * x * y,
                           3.75 * y * z,
                           0.3125 * (3 * y * y - 1),
                           3.75 * x * z,
                           0.9375 * (x * x - z * z)};
            const float* c = rgb + (j * w + i) * 3;
            for (int k = 0; k < 3; k++) {
                if (!(c[k] >= 0 && c[k] <= 1e12f)) {
                    free(rows);
                    return false;
                }
                for (int l = 0; l < 9; l++)
                    sh[l][k] += b[l] * area * c[k];
            }
            base[d->image.offset + j * w + i] = rgbe(c);
            cols[i] = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
            rows[j] += cols[i];
        }
        if (d->image.flags)
            cumulative(base + d->image.flags + h + j * w, cols, w, rows[j]);
        total += (rows[j] *= area);
    }
    if (d->image.flags)
        cumulative(base + d->image.flags, rows, h, total);
    for (int l = 0; l < 9; l++)
        d->diffuse[l] = (Vec4){sh[l][0], sh[l][1], sh[l][2], 0};
    free(rows);
    return true;
}

bool bake_dome(Atlas* a, const float* rgb, int w, int h, double yaw, double ev) {
    const size_t pyramid = mip_size(w, h);
#ifdef TENON_PORTABLE
    const size_t table = 0;
#else
    const size_t table = (size_t)h * (1 + w);
#endif
    if (pyramid + table > MAX_TEXELS - a->count)
        return false;
    const uint32_t end = a->count + pyramid + table;
    if (end > a->capacity) {
        uint32_t* pixels = realloc(a->pixels, end * sizeof(*pixels));
        if (!pixels)
            return false;
        a->pixels = pixels;
        a->capacity = end;
    }
    Dome d = {.image = {a->count, w, h, table ? a->count + pyramid : 0}};
    if (!project(&d, a->pixels, rgb, w, h))
        return false;
    double angle = yaw * pi / 180;
    d.control = (Vec4){cos(angle), sin(angle), exp2(ev), mips(a->pixels + a->count, w, h)};
    a->count = end;
    a->dome = d;
    return true;
}
