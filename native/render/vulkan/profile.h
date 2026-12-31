#ifndef TENON_GPU_PROFILE_H
#define TENON_GPU_PROFILE_H
#include "device.h"
#ifdef __cplusplus
extern "C" {
#endif

typedef enum {
    TIME_BUILD,
    TIME_TEXTURE,
    TIME_TRACE,
    TIME_FILTER,
    TIME_GUIDES,
    TIME_INPUT,
    TIME_SR,
    TIME_RR,
    TIME_TONE,
    TIME_DOWNLOAD,
    TIME_GENERATE,
    TIME_BLIT,
    TIME_HUD,
    TIME_STAGES
} GpuInterval;

/** One start plus a trace, spatial filter and guide copy per tile in the largest batch. */
enum { TILE_BATCH = 16, TIME_SLOTS = 1 + 3 * TILE_BATCH };
typedef struct {
    VkQueryPool pool;
    uint64_t values[2];
    unsigned pending;
    bool filter[2 * TILE_BATCH], observed[2], lost;
} Invocations;

typedef struct {
    VkQueryPool pool;
    Invocations invocations;
    uint64_t mask, film_bytes, upload_bytes, output_bytes, hud_bytes;
    uint32_t batches;
    double ns[TIME_STAGES];
    uint32_t count[TIME_STAGES];
    GpuInterval stage[TIME_SLOTS];
    int frame;
    unsigned marks;
    bool requested, lost;
} GpuProfile;

struct Gpu;
void gpu_counter_enable(struct Gpu* g);
void gpu_counter_collect(struct Gpu* g);
void gpu_counter_event(struct Gpu* g, FILE* output, bool publish);
void gpu_dispatch(struct Gpu* g, uint32_t width, uint32_t height, bool filter);
void gpu_time_event(struct Gpu* g, int stage, int frame, FILE* out);
void gpu_time_free(struct Gpu* g);
void gpu_time_begin(struct Gpu* g);
void gpu_time_mark(struct Gpu* g, GpuInterval interval);
void gpu_time_collect(struct Gpu* g);

#ifdef __cplusplus
}
#endif
#endif
