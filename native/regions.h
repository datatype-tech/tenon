#ifndef TENON_REGIONS_H
#define TENON_REGIONS_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
int64_t tenon_regions_open(int32_t kib, int32_t blocks);
int32_t tenon_regions_models(int64_t handle, int32_t kib);
void tenon_regions_close(int64_t handle);
int32_t tenon_regions_add(int64_t handle, int32_t group, const char* file);
int32_t tenon_regions_bounds(int64_t handle, int32_t index, int32_t count, double x, double z,
                             double radius);
int32_t tenon_regions_locate(int64_t handle, double x, double z, int32_t prior);
/** Queue the nearest and projected region for a single streaming source. */
int32_t tenon_regions_source(int64_t handle, int32_t at, int32_t ahead, int32_t priority,
                             int32_t activate);
int32_t tenon_regions_focus(int64_t handle);
int32_t tenon_regions_lead(int64_t handle, int32_t skip);
void tenon_regions_cancel(int64_t handle);
int32_t tenon_regions_resident(int64_t handle, int32_t group);
/** Negative on failure. Bit zero indicates the requested region is ready. */
int32_t tenon_regions_tick(int64_t handle, int32_t current, int32_t predicted);
/** Make the cache available to synchronous scene import. Zero deselects. */
int32_t tenon_regions_select(int64_t handle);
double tenon_regions_clock(void);
/** flags: already decoded, activated from ready state, cancelled, failed. */
void tenon_regions_stage(int64_t id, int32_t spent, int32_t done, int32_t count, int32_t flags,
                         int64_t us);
int64_t tenon_regions_total(int32_t key);
int64_t tenon_regions_metric(int64_t handle, int32_t key);
#ifdef __cplusplus
}
#endif
#endif
