#ifndef __wasm__
#include "desktop.h"
#include "pace.h"
#include <stdio.h>

bool port_realtime, port_skip_draw;

bool port_timing_options(void) {
    if (port_realtime && !headless) {
        fputs("Tenon: --realtime requires --headless\n", stderr);
        return false;
    }
    if (headless && !limit && !config[REPLAY])
        limit = config[DEMO] ? 840 + (config[INTRO] ? 600 : 0) : 1;
    if (!stride && headless)
        stride = 30;
    return true;
}

/** A headless bot must poll its transport on every simulation step. Stride
 * controls only the image interval. Rebase after a stall, never issue a burst. */
int port_pace_tick(int tick, int stride, int limit) {
    static double deadline;
    const double step = 1.0 / 60;
    double now = port_seconds();
    if (!tick || now >= deadline + step)
        deadline = now;
    while (now < deadline) {
        port_idle();
        now = port_seconds();
    }
    deadline += step;
    port_skip_draw = (tick + 1) % stride && (!limit || tick + 1 < limit);
    return 1;
}
#endif
