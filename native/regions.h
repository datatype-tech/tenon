#ifndef TENON_REGIONS_H
#define TENON_REGIONS_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
int64_t tenon_regions_open(int32_t kib, int32_t blocks);
void tenon_regions_close(int64_t handle);
int32_t tenon_regions_add(int64_t handle, int32_t group, const char* file);
// Negative on failure. Bit zero indicates the requested region is ready.
int32_t tenon_regions_tick(int64_t handle, int32_t current, int32_t predicted);
// Make the cache available to synchronous scene import. Zero deselects.
int32_t tenon_regions_select(int64_t handle);
int64_t tenon_regions_total(int32_t key);
int64_t tenon_regions_metric(int64_t handle, int32_t key);
#ifdef __cplusplus
}
#endif
#endif
