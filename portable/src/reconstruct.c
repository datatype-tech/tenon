#include "trace.h"
#include "workers.h"
#include "particles.h"
#include "reconstruct.h"

// The HUD keeps the requested output dimensions. The world can sample a
// smaller grid while moving. At rest each pass replaces another subpixel
// in every tile. Reprojection never reuses a different camera or mesh.
static Surface work;
static uint32_t* cache;
static float* distance;
static int pass, step, phase, mode, last_width, last_height;
static size_t capacity;
static const int order[16] = {5, 15, 3, 12, 0, 10, 6, 9, 2, 8, 7, 13, 1, 11, 4, 14};

void trace_release(void) {
    free(work.pixels);
    free(work.depth);
    free(cache);
    free(distance);
    work = (Surface){0};
    cache = NULL;
    distance = NULL;
    capacity = 0;
    pass = 0;
    filter_release();
}

static bool ensure(int w, int h) {
    size_t n = (size_t)w * h;
    if (n > capacity) {
        trace_release();
        work.pixels = malloc(n * sizeof(uint32_t));
        work.depth = malloc(n * sizeof(float));
        cache = malloc(n * sizeof(uint32_t));
        distance = malloc(n * sizeof(float));
        if (!work.pixels || !work.depth || !cache || !distance) {
            trace_release();
            return false;
        }
        capacity = n;
    }
    if (w != work.width || h != work.height)
        pass = 0;
    work.width = w;
    work.height = h;
    return true;
}

// Jitter the primary rays before visibility, so silhouettes, highlights
// and masked foliage all participate in the chosen AA mode.
static V3 integrate(int x, int y, float* depth) {
    static const float taps[8][2] = {{.375f, .125f}, {.625f, .875f}, {.125f, .625f}, {.875f, .375f},
                                     {.25f, .375f},  {.75f, .625f},  {.625f, .25f},  {.375f, .75f}};
    if (mode < 2)
        return trace_pixel(x + .5f, y + .5f, depth);
    if (mode == 2) {
        int frame = pass / (step * step), tap = frame % 8;
        V3 c = trace_pixel(x + taps[tap][0], y + taps[tap][1], depth);
        int k = y * screen.width + x;
        if (frame && fabsf(distance[k] - *depth) < .02f * fmaxf(*depth, .001f))
            c = mix(rgb(cache[k]), c, fmaxf(.125f, 1.f / (frame + 1)));
        return c;
    }
    int n = mode == 3 ? 2 : 4;
    V3 sum = black();
    *depth = 0;
    for (int i = 0; i < n; i++) {
        float d;
        V3 c = trace_pixel(x + taps[i][0], y + taps[i][1], &d);
        sum = add(sum, multiply(c, c));
        *depth += d / n;
    }
    return vec(sqrtf(sum.x / n), sqrtf(sum.y / n), sqrtf(sum.z / n));
}

static void scan(void* unused, int line) {
    (void)unused;
    int w = screen.width, h = screen.height;
    int row = line * step;
    for (int col = 0; col < w; col += step) {
        int x = low(w - 1, col + phase % step), y = low(h - 1, row + phase / step);
        float depth;
        V3 sample = integrate(x, y, &depth);
        uint32_t pixel = color(add(sample, vec(.5f, .5f, .5f)));
        if (step == 1) {
            screen.pixels[y * w + x] = pixel;
            screen.depth[y * w + x] = depth;
            if (mode == 2) {
                cache[y * w + x] = pixel;
                distance[y * w + x] = depth;
            }
        } else if (!pass) {
            for (int b = row; b < low(row + step, h); b++)
                for (int a = col; a < low(col + step, w); a++) {
                    cache[b * w + a] = pixel;
                    distance[b * w + a] = depth;
                }
        } else {
            cache[y * w + x] = pixel;
            distance[y * w + x] = depth;
        }
    }
}

static bool render(void) {
    if (!trace_stationary)
        pass = 0;
    phase = step == 4 ? order[pass % 16] : step == 2 ? (pass * 3) % 4 : 0;
    port_workers();
    port_parallel((screen.height + step - 1) / step, scan, NULL);
    if (step > 1) {
        size_t n = (size_t)screen.width * screen.height;
        memcpy(screen.pixels, cache, n * sizeof(uint32_t));
        memcpy(screen.depth, distance, n * sizeof(float));
    }
    pass = 1 + pass % 4096;
    port_particles_draw();
    port_draw_beams();
    if (view.aperture > 0 && trace_quality == 2 && !port_defocus())
        return false;
    return port_grade() && port_filter();
}

bool port_trace_cpu(void) {
    const int width = tenon_port_option(RAY_WIDTH);
    int aa = tenon_port_option(ANTIALIAS);
    if (mode != aa || last_width != width || last_height != screen.height)
        pass = 0;
    mode = aa;
    last_width = width;
    last_height = screen.height;
    step = 1;
    if (!width || width >= screen.width)
        return (mode != 2 || ensure(screen.width, screen.height)) && render();
    if (width * 2 <= screen.width)
        step = width * 4 <= screen.width ? 4 : 2;
    int w = step * width, h = high(1, (int)roundf(screen.height * (float)w / screen.width));
    if (!ensure(w, h))
        return false;
    Surface output = screen;
    float focal = view.focal;
    screen = work;
    view.focal *= (float)w / output.width;
    bool ok = render();
    view.focal = focal;
    screen = output;
    return ok && port_blit(work);
}

#ifndef __wasm__
static void scale_row(void* data, int y) {
    Surface* src = data;
    int w = src->width, h = src->height;
    float v = clampf((y + .5f) * h / screen.height - .5f, 0, h - 1);
    int j = (int)v;
    const uint32_t* a = src->pixels + j * w;
    const uint32_t* b = src->pixels + low(j + 1, h - 1) * w;
    for (int x = 0; x < screen.width; x++) {
        float u = clampf((x + .5f) * w / screen.width - .5f, 0, w - 1);
        int i = (int)u, k = low(i + 1, w - 1);
        V3 p = mix(rgb(a[i]), rgb(a[k]), u - i), q = mix(rgb(b[i]), rgb(b[k]), u - i);
        screen.pixels[y * screen.width + x] = color(add(mix(p, q, v - j), vec(.5f, .5f, .5f)));
    }
}

bool port_blit(Surface src) {
    port_parallel(screen.height, scale_row, &src);
    return true;
}
#endif
