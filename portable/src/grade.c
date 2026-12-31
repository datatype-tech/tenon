#include "draw.h"
#include "filmic.h"
#include "portable.h"
#include "workers.h"

/** A game selects its default before the window or compute device is created.
 * The host still parses its command line/query string afterwards. */
static bool photographic;
int32_t tenon_port_filmic(void) {
    photographic = true;
    return 1;
}
static int width_hint, ray_hint;
int32_t tenon_port_resolution(int32_t width, int32_t rays) {
    if ((width && (width < 320 || width > 3840 || width % 16)) || rays < -1 ||
        (rays > 0 && (rays < 96 || rays > 3840)))
        return 0;
    width_hint = width;
    ray_hint = rays;
    return 1;
}
int port_default_width(void) {
    return width_hint;
}

static int anisotropy = 1;
int32_t tenon_port_texture_filter(int32_t taps) {
    if (taps < 1 || taps > 16 || (taps & (taps - 1)))
        return 0;
    anisotropy = taps;
    return 1;
}
static int aa = -1, style, strength = 75, detail;
int32_t tenon_port_graphics(int32_t mode, int32_t filter, int32_t gain, double pixels) {
    if (mode < -1 || mode > 4 || (unsigned)filter > 7 || (unsigned)gain > 100 ||
        !(pixels >= 0 && pixels <= 64))
        return 0;
    aa = mode;
    style = filter;
    strength = gain;
    detail = (int)(pixels * 1000000.0 + .5);
    return 1;
}
void port_defaults(int32_t* options) {
    options[RAY_WIDTH] = ray_hint;
    options[EFFECTS] = photographic ? 2 : 1;
    options[ANTIALIAS] = aa;
    options[FILTER] = style;
    options[FILTER_GAIN] = strength;
    options[ANISOTROPY] = anisotropy;
    options[DETAIL_PX] = detail;
}

int32_t tenon_port_grade(double ev, double contrast, double saturation, double temperature,
                         double vignette, double bloom) {
    if (!tenon_grade_init(&view.grade, ev, contrast, saturation, temperature, vignette, bloom))
        return 0;
    view.graded = true;
    view.filmic = photographic && tenon_port_option(EFFECTS) == 2;
    return 1;
}

static float srgb(double x) {
    double value = x <= 0.0031308 ? 12.92 * x : 1.055 * pow(x, 1.0 / 2.4) - 0.055;
    return (float)(255 * value + 0.5);
}

/** Unmap the bounded preview image to a light-like signal. 1.1 keeps a
 * clipped white finite, and the inverse leaves neutral pixels unchanged. */
static double decode(double c) {
    double x = c * c / (255.0 * 255.0);
    /** Filmic projects recover the scene-light estimate used by trace_tone.
     * One 8-bit code step bounds the inverse at clipped highlights. */
    if (view.filmic)
        return 0.81 * x / fmax(1.0 - x, 1.0 / 255.0);
    return x / (1.1 - x);
}
static float encode(double x) {
    return (float)(255 * sqrt(1.1 * x / (1 + x)) + 0.5);
}

typedef struct {
    int w, h, step;
    V3* pixels;
} Halo;

static void downsample(void* data, int y) {
    Halo* p = data;
    for (int x = 0; x < p->w; ++x) {
        V3 sum = {0};
        int count = 0;
        for (int j = y * p->step; j < (y + 1) * p->step && j < screen.height; ++j)
            for (int i = x * p->step; i < (x + 1) * p->step && i < screen.width; ++i) {
                V3 c = rgb(screen.pixels[j * screen.width + i]);
                float k = sat((fmaxf(c.x, fmaxf(c.y, c.z)) / 255 - 0.78f) / 0.22f);
                sum = add(sum, scale(multiply(c, c), k * k * (3 - 2 * k)));
                ++count;
            }
        p->pixels[y * p->w + x] = scale(sum, view.grade.bloom / (count * 65025));
    }
}

static V3 glow(const Halo* p, int x, int y) {
    int u = (int)clampf(x, 0, p->w - 1), v = (int)clampf(y, 0, p->h - 1);
    return p->pixels[v * p->w + u];
}
static void tone(void* data, int y) {
    const Halo* p = data;
    double v = (2.0 * y + 1) / screen.height - 1;
    for (int x = 0; x < screen.width; ++x) {
        int index = y * screen.width + x;
        V3 c = rgb(screen.pixels[index]);
        if (p->pixels) {
            float i = (x + 0.5f) / p->step - 0.5f, j = (y + 0.5f) / p->step - 0.5f;
            int a = (int)floorf(i), b = (int)floorf(j);
            V3 l = mix(glow(p, a, b), glow(p, a + 1, b), i - a);
            V3 r = mix(glow(p, a, b + 1), glow(p, a + 1, b + 1), i - a);
            V3 amount = mix(l, r, j - b);
            c = add(c, multiply(sub(vec(255, 255, 255), c), scale(amount, 0.43f)));
        }
        double r = decode(c.x), g = decode(c.y), b = decode(c.z);
        tenon_grade(&view.grade, (2.0 * x + 1) / screen.width - 1, v, &r, &g, &b);
        if (view.filmic) {
            tenon_filmic(&r, &g, &b);
            screen.pixels[index] = color(vec(srgb(r), srgb(g), srgb(b)));
        } else
            screen.pixels[index] = color(vec(encode(r), encode(g), encode(b)));
    }
}

bool port_grade(void) {
    if (!view.graded || tenon_port_option(EFFECTS) != 2)
        return true;
    Halo grid = {0};
    if (view.grade.bloom > 0) {
        grid.step = 3 + screen.height / 64;
        grid.w = (screen.width + grid.step - 1) / grid.step;
        grid.h = (screen.height + grid.step - 1) / grid.step;
        grid.pixels = malloc(sizeof(V3) * grid.w * grid.h);
        if (!grid.pixels)
            return false;
        port_parallel(grid.h, downsample, &grid);
    }
    port_parallel(screen.height, tone, &grid);
    free(grid.pixels);
    return true;
}
