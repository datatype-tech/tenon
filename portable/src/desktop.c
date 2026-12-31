#include "monitor.h"
#ifdef TENON_COMPUTE
#include "../vk/display.h"
#endif
#include "neural.h"
#include "inspect.h"
#include "desktop.h"
#include "pace.h"
#include "panel.h"
#include "photo.h"
#include "review.h"
#include "gpu.h"
#include <runtime.h>
#include <stdio.h>
#include <math.h>
static bool photo_saved;
bool headless = false;
int renderer;
bool port_debug;
static bool hold;
static int ticks, frames, step_budget, batch;
static char caption[300];
static double clock_time, lag;
const char* capture;
const char *input_file, *record_file, *save_dir, *audio_file;

int32_t tenon_port_open(const char* title) {
    snprintf(caption, sizeof caption, "%s", title);
    return port_player_start(title);
}

/** Consume host shortcuts here so debug actions never enter a replay. */
static bool poll_debug(void) {
    static bool picture;
    for (;;) {
        int x = input.x, y = input.y;
        port_poll();
        if (!input.running)
            return false;
        if (input.edge & PICTURE_KEY) {
            picture = true;
            input.edge &= ~PICTURE_KEY;
        }
        if (picture && frames) {
            picture = false;
            if (!port_panel() || !port_display(hold))
                return false;
            port_metrics_pause();
            clock_time = lag = 0;
            if (port_debug || hold)
                port_stats(caption, frames, hold, true);
            continue;
        }
        if (input.edge & PHOTO_KEY) {
            input.edge &= ~PHOTO_KEY;
            if (frames) {
                port_shoot(8, NULL);
                port_metrics_pause();
                if (!input.running)
                    return false;
                clock_time = lag = 0;
                if (!hold)
                    return true;
                port_stats(caption, frames, hold, true);
            }
        }
        const int keys = input.shortcuts;
        input.shortcuts = 0;
        if ((keys & AA_KEY) && !neural.active)
            config[ANTIALIAS] = (config[ANTIALIAS] + 1) % 5;
        if (keys & FILTER_KEY)
            config[FILTER] = (config[FILTER] + 1) % 8;
        if (keys & VIEW_KEY)
            port_set_channel((port_channel + 1) % VIEW_COUNT);
        if (keys & DEBUG_INFO)
            port_debug = !port_debug;
        if (keys & DEBUG_HOLD)
            hold = !hold;
        if (keys & DEBUG_STEP)
            hold = true;
        if (keys && (port_debug || hold || (keys & (AA_KEY | FILTER_KEY | VIEW_KEY))))
            port_stats(caption, frames, hold, true);
        else if (keys)
            port_caption(caption);
        if (keys & (DEBUG_INFO | DEBUG_HOLD | DEBUG_STEP))
            port_metrics_pause();
        bool inspect = port_debug && (input.x != x || input.y != y);
        if (hold && (keys || inspect) && frames && !port_display(hold))
            return false;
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
    if (!batch && !port_before_input())
        return -1;
    int steps = port_realtime ? port_pace_tick(ticks, stride, limit) : stride;
    if (review_clock.count)
        steps = review_steps(frames);
    input.wheel = 0;
    relative_frame(&input.pointer);
    if (!headless && stride && limit) {
        /** Explicit stride makes an offline capture reproducible, even
         * when shader compilation takes longer than a simulation tick. */
        input.edge = 0;
        if (!poll_debug())
            return input.running ? -1 : 0;
        if (hold)
            steps = 1;
    } else if (!headless) {
        input.edge = 0;
        do {
            if (!poll_debug())
                return input.running ? -1 : 0;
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
    if (!batch)
        port_video_begin(!frames);
    ticks += steps;
    step_budget = steps;
    if (!batch)
        port_metrics_begin();
    batch += steps;
    neural.steps = batch;
    return steps;
}
bool port_script_pause(int remaining) {
    if (remaining < 0 || remaining >= step_budget)
        return false;
    ticks -= remaining;
    batch -= remaining;
    neural.steps = batch;
    port_debug = hold = true;
    return true;
}
int32_t tenon_port_show(void) {
    port_video_end(hold);
#ifdef TENON_COMPUTE
    if (port_vulkan_window) {
        display.pacing.frame = frames;
        display.frame_due = true;
    }
#endif
    if ((port_review_path && !port_review_begin(frames, ticks)) || !port_generation_show(hold))
        return 0;
    port_metrics_end(frames, batch, hold);
    if (port_review_path && !port_review_rendered())
        return 0;
    batch = 0;
    ++frames;
    port_sample_probe();
    if (photo_samples && ticks == limit) {
        photo_saved = port_shoot(photo_samples, capture) == 1;
        if (!photo_saved)
            return 0;
    }
    if (port_debug || hold)
        port_stats(caption, frames, hold, hold);
    return headless || port_display(hold);
}

int32_t tenon_port_close(void) {
    if (frames)
        port_report_probe();
    if (port_debug)
        printf("Tenon debug | %s | %dx%d | %d frames\n", screen.hardware ? "Vulkan RT" : "CPU RT",
               screen.width, screen.height, frames);
    /** DestroyWindow sends WM_KILLFOCUS and clears the Escape edge.
     * Finalize host timings before releasing input for a clean user exit. */
    bool timings = port_metrics_close();
    port_display_close();
    int ok = !capture || (photo_samples ? photo_saved : port_frame_png(capture));
    if (!ok)
        fprintf(stderr, "Tenon: cannot write %s\n", capture);
    bool archive = !port_review_path || port_review_close(frames);
    port_release();
    return ok && timings && archive;
}
