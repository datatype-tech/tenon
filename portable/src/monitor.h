#ifndef TENON_DESKTOP_MONITOR_H
#define TENON_DESKTOP_MONITOR_H
#ifndef __wasm__
#include "desktop.h"

/** Logical storage buffers only. Driver memory, staging copies and
 * query resources are separate from the buffers bound to the shaders. */
typedef struct {
    uint64_t scene, texture, film, total, used, written;
    uint32_t texture_written, texture_copied;
    uint32_t active, resident, capacity, budget, hits, evictions, vertex_bytes;
} BufferMetrics;

/** Boundaries on the host clock. The Vulkan stage includes submission,
 * execution and readback. None of these values is a device timestamp. */
enum { FRAME_BEGIN, SCENE_END, BVH_END, TRACE_END, HUD_END, STAGES = HUD_END, HISTORY = 90 };
typedef struct {
    double stamp[STAGES + 1], ms[STAGES], work[HISTORY], p95, fps;
    /** Device-clock durations in milliseconds for trace, fill and resolve. */
    double gpu[3];
    unsigned gpu_mask;
    BufferMetrics buffers;
    int pass, passes, frame, budget, samples;
    bool cached, tracking;
} FrameMetrics;
extern FrameMetrics metrics;
extern bool port_profile;
extern const char* port_trace_path;
void port_metrics_begin(void);
void port_mark(int stage);
void port_metrics_grid(int pass, int passes, bool cached, bool tracking);
void port_metrics_end(int frame, int budget, bool hold);
void port_metrics_pause(void);
double port_metrics_p95(void);
bool port_metrics_close(void);
bool port_display(bool hold);
void port_display_release(void);

bool port_times_open(void);
void port_times_write(void);
void port_times_script(const char* message);
bool port_times_close(bool commit);
int port_make_parents(char* path);
#endif
#endif
