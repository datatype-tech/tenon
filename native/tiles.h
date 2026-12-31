#ifndef TENON_TILES_H
#define TENON_TILES_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif

/** begin returns one for the serial Bid caller, or the requested lane count.
 * Flags select probe shading (bit 0) and whole live scanlines (bit 1).
 * run returns the joined worker count (zero on a staging or shading error). */
int32_t tenon_tiles_begin(int64_t id, int32_t threads, int32_t flags);
int32_t tenon_tiles_push(int64_t id, double value);
int32_t tenon_tiles_run(int64_t id);

/** These only resolve inside the synchronous, thread-local shading scope. */
int64_t tenon_tiles_info(int64_t id, int32_t field);
double tenon_tiles_read(int64_t id, int32_t index);
int32_t tenon_tiles_next(int64_t id);

#ifdef __cplusplus
}
#endif
#endif
