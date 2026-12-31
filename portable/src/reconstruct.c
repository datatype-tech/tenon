#include "monitor.h"
#include "inspect.h"
#include "trace.h"
#include "velocity.h"
#include "workers.h"
#include "particles.h"
#include "reconstruct.h"
#include "sampling.h"
#include "hold.h"

/** The HUD keeps the requested output dimensions. The world can sample a
 * smaller grid while moving. At rest each pass replaces another subpixel
 * in every tile. During small camera moves TAA reprojects visible surfaces. */
static Surface work;
static uint32_t *cache, *shadow;
static float* distance;
static int pass, mode, tracking;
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
    free(shadow);
    shadow = NULL;
    free(distance);
    work = (Surface){0};
    cache = NULL;
    distance = NULL;
    capacity = 0;
    pass = 0;
    hold_release();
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
    bool spread = trace_spread(mode);
    if (spread && !shadow) {
        shadow = malloc(capacity * sizeof(uint32_t));
        if (!shadow)
            return false;
        pass = 0;
    } else if (shadow && !spread) {
        free(shadow);
        shadow = NULL;
    }
    if (w != work.width || h != work.height)
        pass = 0;
    work.width = w;
    work.height = h;
    return true;
}

static void scan(void* unused, int line) {
    (void)unused;
    int w = screen.width, h = screen.height;
    int row = line * h / grid.rows, bottom = (line + 1) * h / grid.rows;
    bool flow = tracking && velocity_ready();
    int frame = pass / grid.passes;
    for (int i = 0; i < grid.columns; i++) {
        int col = i * w / grid.columns, right = (i + 1) * w / grid.columns;
        int dx = right - col, dy = bottom - row;
        /** Unequal edge tiles must take each jitter position once per sweep. */
        if (mode == 2 && pass % grid.passes >= dx * dy)
            continue;
        int phase = tracking ? moving_slot(dx, dy, tracking) : trace_slot(dx, dy, pass);
        int x = col + phase % dx, y = row + phase / dx;
        float depth;
        int index = y * w + x;
        V3 offset = {0};
        V3 sample = trace_integrate(x, y, frame, tracking, mode, &depth,
                                    shadow ? shadow + index : NULL, flow ? &offset : NULL);
        if (mode == 2 && frame)
            sample = trace_accumulate(cache[index], distance[index], frame, sample, &depth);
        uint32_t pixel = tracking && (grid.passes == 1 || previous_view.fixed)
                             ? trace_history(x, y, depth, sample, .65f, offset)
                             : color(add(sample, vec(.5f, .5f, .5f)));
        if (!cache) {
            screen.pixels[y * w + x] = pixel;
            screen.depth[y * w + x] = depth;
        } else if (!pass && dx * dy > 1) {
            /** During motion, holes only need a displacement and seed depth. */
            uint32_t hint = flow ? velocity_pack(offset) : pixel;
            for (int b = row; b < bottom; b++)
                for (int a = col; a < right; a++) {
                    cache[b * w + a] = flow && (b != y || a != x) ? hint : pixel;
                    if (shadow)
                        shadow[b * w + a] = shadow[index];
                    distance[b * w + a] = depth;
                }
        } else {
            cache[y * w + x] = pixel;
            distance[y * w + x] = depth;
        }
    }
}

#ifdef __wasm__
__attribute__((import_module("tenon"), import_name("rows"))) extern int web_rows(int count);
__attribute__((export_name("tenon_trace_rows"))) void trace_rows(int first, int stride, int n) {
    for (int row = first; row < n; row += stride)
        scan(NULL, row);
}
#endif

static void copy_history(void) {
    size_t n = (size_t)screen.width * screen.height;
    memcpy(screen.pixels, cache, n * sizeof(uint32_t));
    memcpy(screen.depth, distance, n * sizeof(float));
}

static bool render(void) {
    tracking = mode == 2 && pass && cache ? previous_view.age : 0;
    if (tracking)
        copy_history();
    if (!trace_stationary)
        pass = 0;
    hold_prepare(grid, tracking && previous_view.fixed);
    port_workers();
    int limit = grid.passes * (mode == 2 ? 8 : 1);
    bool reuse = cache && pass >= limit && trace_idle >= limit;
#ifdef __wasm__
    status = grid.passes | (low(grid.passes, pass + 1) << 8) | (reuse << 16) |
             ((tracking != 0) << 17) | ((tracking && velocity_ready()) << 18) |
             ((tracking && previous_view.fixed) << 19);
#else
    port_metrics_grid(pass, grid.passes, reuse, tracking != 0);
#endif
#ifdef __wasm__
    if (!reuse && !web_rows(grid.rows))
#else
    if (!reuse)
#endif
        port_parallel(grid.rows, scan, NULL);
    if (!reuse && !port_channel && pass + 1 < grid.passes)
        trace_estimate(grid, pass, tracking, cache, distance, shadow);
    if (shadow) {
        memcpy(screen.depth, distance, (size_t)screen.width * screen.height * sizeof(float));
        trace_shadows(cache, shadow, shadow_kernel(grid, pass, mode));
    } else if (cache)
        copy_history();
    pass = 1 + pass % 1048576;
    if (port_channel)
        return true;
    port_particles_draw();
    port_draw_beams();
    if (view.aperture > 0 && trace_quality == 2 && !port_defocus())
        return false;
    return port_grade() && port_filter(tracking && previous_view.fixed && grid.passes == 1);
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
    if (!ensure(grid.width, grid.height, stage) &&
        (grid.passes > 1 || mode == 2 || trace_spread(mode)))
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
