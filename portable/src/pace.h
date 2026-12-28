#ifndef TENON_PACE_H
#define TENON_PACE_H
#include <stdbool.h>

extern bool port_realtime, port_skip_draw;
int port_pace_tick(int tick, int stride, int limit);
bool port_timing_options(void);
#endif
