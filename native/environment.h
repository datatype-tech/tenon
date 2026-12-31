#ifndef TENON_ENVIRONMENT_H
#define TENON_ENVIRONMENT_H
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/** Frame-local input to the optional parallel film kernels. Begin returns
 * 2 for the Bid implementation, 1 for the parallel path and 0 on error. */
int32_t tenon_environment_begin(int64_t frame, int32_t active, double time, double speed,
                                double rain, double cloud, double flash, double density,
                                double fog_start);
int32_t tenon_environment_cycle(int64_t frame, double stars, double fill, double r, double g,
                                double b);
int32_t tenon_environment_scatter(int64_t frame, int32_t slot, double gain);
int32_t tenon_environment_color(int64_t frame, int32_t slot, double r, double g, double b);
int32_t tenon_environment_water(int64_t frame, int32_t object, int32_t kind, double level,
                                double flow, double foam, double impact, double r, double g,
                                double b, double ar, double ag, double ab);
int32_t tenon_environment_wake(int64_t frame, int32_t object, double x, double z, double dx,
                               double dz, double scale, double power);
int32_t tenon_environment_grade(int64_t frame, double ev, double contrast, double saturation,
                                double temperature, double vignette, double bloom);
int32_t tenon_environment_night(int64_t id, double top_r, double top_g, double top_b, double mist_r,
                                double mist_g, double mist_b, double floor_r, double floor_g,
                                double floor_b, double moon_r, double moon_g, double moon_b,
                                double cx, double cy, double start, double extinction,
                                double radius, double wind, double offset, double bloom);
int32_t tenon_environment_apply(int64_t frame, int32_t pass);

#ifdef __cplusplus
}
#endif
#endif
