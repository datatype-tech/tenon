#include "inspect.h"
#include "trace.h"
#include "workers.h"
#include "particles.h"
#include "reconstruct.h"
#include "sampling.h"

// The HUD keeps the requested output dimensions. The world can sample a
// smaller grid while moving. At rest each pass replaces another subpixel
// in every tile. Reprojection never reuses a different camera or mesh.
static Surface work;
static uint32_t* cache;
static float* distance;
static int pass, mode;
static TraceGrid grid;
#ifdef __wasm__
static int status;
__attribute__((export_name("tenon_refinement"))) int tenon_refinement(void) {
    return status;
}
#endif
static size_t capacity;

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

static bool ensure(int w, int h, bool stage) {
    size_t n = (size_t)w * h;
    if (n > capacity || (stage && !work.pixels)) {
        trace_release();
        if (stage) {
            work.pixels = malloc(n * sizeof(uint32_t));
            work.depth = malloc(n * sizeof(float));
        }
        cache = malloc(n * sizeof(uint32_t));
        distance = malloc(n * sizeof(float));
        if ((stage && (!work.pixels || !work.depth)) || !cache || !distance) {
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
static V3 integrate(int x, int y, int frame, float* depth) {
    static const float taps[8][2] = {{.375f, .125f}, {.625f, .875f}, {.125f, .625f}, {.875f, .375f},
                                     {.25f, .375f},  {.75f, .625f},  {.625f, .25f},  {.375f, .75f}};
    if (mode < 2)
        return trace_pixel(x + .5f, y + .5f, depth);
    if (mode == 2) {
        int tap = frame % 8;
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
    int row = line * h / grid.rows, bottom = (line + 1) * h / grid.rows;
    for (int i = 0; i < grid.columns; i++) {
        int col = i * w / grid.columns, right = (i + 1) * w / grid.columns;
        int dx = right - col, dy = bottom - row;
        int phase = trace_slot(dx, dy, pass);
        int x = col + phase % dx, y = row + phase / dx;
        float depth;
        V3 sample = integrate(x, y, pass / (dx * dy), &depth);
        uint32_t pixel = color(add(sample, vec(.5f, .5f, .5f)));
        if (!cache) {
            screen.pixels[y * w + x] = pixel;
            screen.depth[y * w + x] = depth;
        } else if (!pass && dx * dy > 1) {
            for (int b = row; b < bottom; b++)
                for (int a = col; a < right; a++) {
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
    port_workers();
    int limit = grid.passes * (mode == 2 ? 8 : 1);
    bool reuse = cache && pass >= limit && trace_idle >= limit;
#ifdef __wasm__
    status = grid.passes | (low(grid.passes, pass + 1) << 8) | (reuse << 16);
#endif
    if (!reuse)
        port_parallel(grid.rows, scan, NULL);
    if (cache) {
        size_t n = (size_t)screen.width * screen.height;
        memcpy(screen.pixels, cache, n * sizeof(uint32_t));
        memcpy(screen.depth, distance, n * sizeof(float));
    }
    pass = 1 + pass % 1048576;
    if (port_channel)
        return true;
    port_particles_draw();
    port_draw_beams();
    if (view.aperture > 0 && trace_quality == 2 && !port_defocus())
        return false;
    return port_grade() && port_filter();
}

bool port_trace_cpu(void) {
    TraceGrid next = trace_grid();
    int aa = port_channel ? 0 : tenon_port_option(ANTIALIAS);
    if (mode != aa || grid.columns != next.columns || grid.rows != next.rows ||
        grid.width != next.width || grid.height != next.height)
        pass = 0;
    mode = aa;
    grid = next;
    bool stage = grid.width != screen.width;
#ifdef __wasm__
    stage = grid.passes > 1;
#endif
    if (!ensure(grid.width, grid.height, stage) && (grid.passes > 1 || mode == 2))
        return false;
    if (!stage)
        return render();
    Surface output = screen;
    float focal = view.focal;
    screen = work;
    view.focal *= (float)grid.width / output.width;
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
