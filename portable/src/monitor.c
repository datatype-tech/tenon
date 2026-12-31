#ifndef __wasm__
#include "monitor.h"
#include "neural.h"
#include <math.h>
#include <stdio.h>

bool port_profile;
FrameMetrics metrics;
static bool active;
static double mean[STAGES], baseline;
static int frames, passed, timed;
static double device[3];

void port_metrics_begin(void) {
    active = port_trace_path || port_profile || !headless;
    if (!active)
        return;
    metrics.stamp[FRAME_BEGIN] = port_seconds();
    for (int i = 1; i <= STAGES; ++i)
        metrics.stamp[i] = 0;
    metrics.gpu_mask = 0;
    metrics.buffers = (BufferMetrics){0};
    metrics.pass = metrics.passes = 0;
    metrics.cached = metrics.tracking = false;
}

void port_mark(int stage) {
    if (active)
        metrics.stamp[stage] = port_seconds();
}

void port_metrics_grid(int pass, int passes, bool cached, bool tracking) {
    if (!active)
        return;
    metrics.pass = low(passes, pass + 1);
    metrics.passes = passes;
    metrics.cached = cached;
    metrics.tracking = tracking;
}

void port_metrics_pause(void) {
    /** A pause, modal menu or F8 photo does not represent a slow game frame. */
    neural.interrupted = true;
    baseline = metrics.fps = 0;
    passed = 0;
}

static int compare(const void* a, const void* b) {
    double x = *(const double*)a, y = *(const double*)b;
    return (x > y) - (x < y);
}

static void history(double now, bool hold) {
    if (hold)
        port_metrics_pause();
    else if (baseline <= 0)
        baseline = now;
    else {
        ++passed;
        if (now > baseline && (now - baseline >= .4 || !metrics.fps)) {
            metrics.fps = passed / (now - baseline);
            baseline = now;
            passed = 0;
        }
    }
    if (metrics.samples == HISTORY)
        memmove(metrics.work, metrics.work + 1, (HISTORY - 1) * sizeof(double));
    else
        ++metrics.samples;
    int size = metrics.samples;
    metrics.work[size - 1] = 1000 * (now - metrics.stamp[FRAME_BEGIN]);
}

/** Keep the last frames for F3 while frozen, but pay for sorting only
 * when statistics are actually on screen. */
double port_metrics_p95(void) {
    int size = metrics.samples;
    if (!size)
        return 0;
    double sorted[HISTORY];
    memcpy(sorted, metrics.work, size * sizeof(double));
    qsort(sorted, size, sizeof(double), compare);
    return sorted[(size * 95 - 1) / 100];
}

void port_metrics_end(int frame, int budget, bool hold) {
    if (!active)
        return;
    metrics.frame = frame;
    metrics.budget = budget;
    /** UI-only games may skip the 3D pass. Account for the entire frame as UI
     * instead of reporting stale render times from the previous scene. */
    for (int i = 0; i < STAGES; ++i) {
        double start = metrics.stamp[i], end = fmax(start, metrics.stamp[i + 1]);
        metrics.stamp[i + 1] = end;
        metrics.ms[i] = (end - start) * 1000;
        mean[i] += metrics.ms[i];
    }
    ++frames;
    if (metrics.gpu_mask) {
        ++timed;
        for (int i = 0; i < 3; ++i)
            if (metrics.gpu_mask & (1u << i))
                device[i] += metrics.gpu[i];
    }
    if (!headless)
        history(metrics.stamp[HUD_END], hold);
    if (port_trace_path)
        port_times_write();
    active = false;
}

bool port_metrics_close(void) {
    port_display_release();
    if (port_profile && frames) {
        printf("Tenon profile | %d frames | scene %.3f ms | bvh %.3f ms | trace %.3f ms | hud %.3f "
               "ms\n",
               frames, mean[0] / frames, mean[1] / frames, mean[2] / frames, mean[3] / frames);
    }
    if (port_profile && timed)
        printf("Tenon GPU | %d frames | trace %.3f ms | fill %.3f ms | resolve %.3f ms\n", timed,
               device[0] / timed, device[1] / timed, device[2] / timed);
    return port_times_close(frames > 0 && (!active || (input.edge & EXIT_KEY)));
}
#endif
