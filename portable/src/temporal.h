#ifndef TENON_PORT_TEMPORAL_H
#define TENON_PORT_TEMPORAL_H
#include "draw.h"

typedef struct {
    V3 eye, forward, right, up;
    float focal;
    int age;
    bool fixed;
} CameraHistory;

extern CameraHistory previous_view;
/** Consumes the previous view after the caller has compared stable frames. */
bool trace_camera_change(PortView* old, bool valid, bool stable);
uint32_t trace_history(int x, int y, float depth, V3 current, float weight, V3 offset);
#endif
