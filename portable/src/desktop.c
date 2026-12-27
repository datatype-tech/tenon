#include "inspect.h"
#include "desktop.h"
#include "photo.h"
#include "gpu.h"
#include "../../native/pages.h"
#include <runtime.h>
#include <stdio.h>
#include <math.h>
static bool photo_saved;

Input input = {.x = -1, .y = -1, .running = true};
bool headless = false;
int renderer;
int config[OPTIONS] = {
    800, 450, 0, -1, 0, 0, -1, -1, 2, [EFFECTS] = 1, [ANTIALIAS] = -1, [FILTER_GAIN] = 75};
int limit, stride;
bool port_debug;
static bool hold;
static int ticks, frames, last_frame;
static char caption[300];
static double baseline;
static double clock_time, lag;
const char* capture;
const char *input_file, *record_file, *save_dir, *audio_file;

int32_t tenon_port_open(const char* title) {
    port_defaults(config);
    if (!port_options() || !port_surface(config[WIDTH], config[HEIGHT]))
        return 0;
    if (renderer == 2 || (!renderer && !headless))
        screen.hardware = port_compute_start(renderer == 2);
    if (renderer == 2 && !screen.hardware) {
        port_release();
        fputs("Tenon: Vulkan 1.1 compute unavailable for GPU ray tracing\n", stderr);
        return 0;
    }
    if (config[ANTIALIAS] < 0)
        config[ANTIALIAS] = (limit || headless) ? 0 : 1;
    if (!config[RAY_WIDTH])
        config[RAY_WIDTH] = limit ? screen.width : screen.hardware ? 1280 : 336;
    snprintf(caption, sizeof caption, "%s", title);
    if (!headless && !port_open_window(title)) {
        port_compute_stop();
        port_release();
        fputs("Tenon: cannot open the game window\n", stderr);
        return 0;
    }
    return 1;
}
// Desktop windows have no host page or on-screen touch controls.
int32_t tenon_port_pad(int32_t kind, int32_t mask, const char* mark, const char* label) {
    if (kind == -2)
        input.orbit = mask != 0;
    (void)mark;
    (void)label;
    return 1;
}
int32_t tenon_port_option(int32_t index) {
    return (unsigned)index < OPTIONS ? config[index] : 0;
}
int32_t tenon_port_progress(int32_t completed, int32_t total) {
    (void)completed;
    (void)total;
    if (!headless)
        port_poll();
    return input.running ? 1 : 0;
}
static void stats(bool force) {
    if (headless)
        return;
    double now = port_seconds(), elapsed = now - baseline;
    if (!force && elapsed < 0.4)
        return;
    if (port_debug || hold || force) {
        const double fps = baseline && elapsed > 0 ? (frames - last_frame) / elapsed : 0;
        char text[480];
        snprintf(text, sizeof text, "%s  |  %s  %dx%d  |  %.1f FPS  |  #%d%s  |  %s  %s  %s",
                 caption, screen.hardware ? "Vulkan RT" : "CPU RT", screen.width, screen.height,
                 fps, frames, hold ? "  HOLD" : "", port_aa[config[ANTIALIAS]],
                 port_looks[config[FILTER]], port_channels[port_channel]);
        int pages = (int)tenon_pages_total(0);
        if (pages) {
            size_t n = strlen(text);
            snprintf(text + n, sizeof text - n, "  |  Pages %d/%d  %d KiB  pending %d",
                     (int)tenon_pages_total(4), pages, (int)(tenon_pages_total(2) / 1024),
                     (int)tenon_pages_total(8));
        }
        port_caption(text);
    }
    baseline = now;
    last_frame = frames;
}

// Consume host shortcuts here so debug actions never enter a replay.
static bool poll_debug(void) {
    for (;;) {
        port_poll();
        if (!input.running)
            return false;
        if (input.edge & PHOTO_KEY) {
            input.edge &= ~PHOTO_KEY;
            if (frames) {
                port_shoot(8, NULL);
                if (!input.running)
                    return false;
                clock_time = lag = 0;
                if (!hold)
                    return true;
                stats(true);
            }
        }
        int keys =
            input.edge & (DEBUG_INFO | DEBUG_HOLD | DEBUG_STEP | AA_KEY | FILTER_KEY | VIEW_KEY);
        if (keys & AA_KEY)
            config[ANTIALIAS] = (config[ANTIALIAS] + 1) % 5;
        if (keys & FILTER_KEY)
            config[FILTER] = (config[FILTER] + 1) % 8;
        if (keys & VIEW_KEY)
            port_set_channel((port_channel + 1) % VIEW_COUNT);
        input.edge &= ~keys;
        if (keys & DEBUG_INFO)
            port_debug = !port_debug;
        if (keys & DEBUG_HOLD)
            hold = !hold;
        if (keys & DEBUG_STEP)
            hold = true;
        if (keys && (port_debug || hold || (keys & (AA_KEY | FILTER_KEY | VIEW_KEY))))
            stats(true);
        else if (keys)
            port_caption(caption);
        if (hold || (keys & DEBUG_HOLD)) {
            clock_time = 0;
            lag = 0;
        }
        if (!hold || (keys & DEBUG_STEP) || (input.edge & EXIT_KEY))
            return true;
        port_idle();
    }
}

int32_t tenon_port_pump(void) {
    if (limit && ticks >= limit)
        return 0;
    int steps = stride;
    input.wheel = 0;
    if (!headless && stride && limit) {
        // Explicit stride makes an offline capture reproducible, even
        // when shader compilation takes longer than a simulation tick.
        input.edge = 0;
        if (!poll_debug())
            return 0;
        if (hold)
            steps = 1;
    } else if (!headless) {
        input.edge = 0;
        do {
            if (!poll_debug())
                return 0;
            double now = port_seconds();
            lag += clock_time ? fmin((now - clock_time) * 60, 8) : 1;
            clock_time = now;
            if (lag < 1)
                port_idle();
        } while (lag < 1);
        steps = (int)lag;
        lag -= steps;
    }
    if (limit)
        steps = low(steps, limit - ticks);
    ticks += steps;
    return steps;
}
int32_t tenon_port_show(void) {
    ++frames;
    port_sample_probe();
    if (photo_samples && ticks == limit) {
        photo_saved = port_shoot(photo_samples, capture) == 1;
        if (!photo_saved)
            return 0;
    }
    if (port_debug || hold)
        stats(hold);
    return headless || port_present();
}

int32_t tenon_port_close(void) {
    if (frames)
        port_report_probe();
    if (port_debug)
        printf("Tenon debug | %s | %dx%d | %d frames\n", screen.hardware ? "Vulkan RT" : "CPU RT",
               screen.width, screen.height, frames);
    if (!headless)
        port_close_window();
    int ok = !capture || (photo_samples ? photo_saved : port_frame_png(capture));
    if (!ok)
        fprintf(stderr, "Tenon: cannot write %s\n", capture);
    port_compute_stop();
    port_release();
    return ok;
}
