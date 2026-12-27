#include "desktop.h"
#include "photo.h"
#include <runtime.h>
#include <stdio.h>
#include <math.h>
static bool photo_saved;

Input input = {.x = -1, .y = -1, .running = true};
bool headless = false;
int renderer;
int config[OPTIONS] = {800, 450, 0, -1, 0, 0, -1, -1, 2, [EFFECTS] = 1};
int limit, stride;
bool port_debug;
static bool hold;
static int ticks, frames, last_frame;
static char caption[300];
static double baseline;
static double clock_time, lag;
const char* capture;
const char *input_file, *record_file, *save_dir, *audio_file;

void port_button(int code, bool pressed) {
    if (pressed) {
        input.edge |= code & ~input.mouse;
        input.mouse |= code;
    } else
        input.mouse &= ~code;
}
Box2 port_letterbox(int w, int h) {
    if (w < 1 || h < 1)
        return (Box2){0, 0, 1, 1};
    double s = fmin((double)w / screen.width, (double)h / screen.height);
    int x = high(1, round(screen.width * s)), y = high(1, round(screen.height * s));
    return (Box2){(w - x) / 2, (h - y) / 2, x, y};
}
void port_mouse(int x, int y, Box2 b) {
    input.x = (int)floor((x - b.x) * (double)screen.width / b.w);
    input.y = (int)floor((y - b.y) * (double)screen.height / b.h);
}
int32_t tenon_port_open(const char* title) {
    config[EFFECTS] = port_effects_default();
    if (!port_options() || !port_surface(config[WIDTH], config[HEIGHT]))
        return 0;
    snprintf(caption, sizeof caption, "%s", title);
    if (!headless && !port_open_window(title)) {
        port_release();
        fputs("Tenon: cannot open the game window\n", stderr);
        return 0;
    }
    return 1;
}
// Desktop windows have no host page or on-screen touch controls.
int32_t tenon_port_pad(int32_t kind, int32_t mask, const char* mark, const char* label) {
    (void)kind;
    (void)mask;
    (void)mark;
    (void)label;
    return 1;
}
int32_t tenon_port_option(int32_t index) {
    return (unsigned)index < OPTIONS ? config[index] : 0;
}
int32_t tenon_port_input(int32_t index) {
    int state[] = {(input.held | input.controller | input.mouse) &
                       ~(DEBUG_INFO | DEBUG_HOLD | DEBUG_STEP | PHOTO_KEY),
                   input.edge,
                   input.x,
                   input.y,
                   input.move,
                   input.aim};
    return (unsigned)index < 6 ? state[index] : 0;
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
    if (port_debug || hold) {
        const double fps = baseline && elapsed > 0 ? (frames - last_frame) / elapsed : 0;
        char text[480];
        snprintf(text, sizeof text, "%s  |  %s  %dx%d  |  %.1f FPS  |  #%d%s", caption,
                 screen.hardware ? "OpenGL" : "CPU", screen.width, screen.height, fps, frames,
                 hold ? "  HOLD" : "");
        port_caption(text);
    } else if (force)
        port_caption(caption);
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
        int keys = input.edge & (DEBUG_INFO | DEBUG_HOLD | DEBUG_STEP);
        input.edge &= ~keys;
        if (keys & DEBUG_INFO)
            port_debug = !port_debug;
        if (keys & DEBUG_HOLD)
            hold = !hold;
        if (keys & DEBUG_STEP)
            hold = true;
        if (keys)
            stats(true);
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
    if (!headless && stride && limit) {
        // Explicit stride makes an offline GL capture reproducible, even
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
    if (photo_samples && ticks == limit) {
        photo_saved = port_shoot(photo_samples, capture) == 1;
        if (!photo_saved)
            return 0;
    }
    if (port_debug || hold)
        stats(hold);
    return headless || port_present();
}

bool port_wants_capture(void) {
    return !photo_samples && capture && (!limit || ticks == limit);
}
int32_t tenon_port_close(void) {
    if (port_debug)
        printf("Tenon debug | %s | %dx%d | %d frames\n", screen.hardware ? "OpenGL" : "CPU",
               screen.width, screen.height, frames);
    if (!headless)
        port_close_window();
    int ok = !capture || (photo_samples ? photo_saved : port_frame_png(capture));
    if (!ok)
        fprintf(stderr, "Tenon: cannot write %s\n", capture);
    port_release();
    return ok;
}
