#ifndef TENON_EFFECTS_API_H
#define TENON_EFFECTS_API_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif

/** Copies Bid-computed volume records to the ray-tracing backend. */
int32_t tenon_effects_begin(int64_t frame);
int32_t tenon_effects_put(int64_t frame, double x, double y, double z, double radius, double ax,
                          double ay, double az, double stretch, double r, double g, double b,
                          double density);
int32_t tenon_effects_bound(int64_t frame, int32_t group, double x, double y, double z,
                            double squared_radius);

#ifdef __cplusplus
}
#endif
#endif
