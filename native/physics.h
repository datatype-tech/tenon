#ifndef TENON_PHYSICS_API_H
#define TENON_PHYSICS_API_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif

/* Physics world and body handles, used on the owning simulation thread.
 * shape 0 box (full extents), 1 sphere (radius), 2 capsule (radius, cylinder length).
 * motion 0 static, 1 dynamic, 2 kinematic. Ray fraction in [0,1], -1 on miss. */
int64_t tenon_physics_open(double gx, double gy, double gz);
/* 0 selects the default, 1 the shared C solver, 2 Jolt. Unavailable choices fail. */
int64_t tenon_physics_open_backend(int32_t mode, double gx, double gy, double gz);
int32_t tenon_physics_backend(int64_t world);
void tenon_physics_close(int64_t world);
int32_t tenon_physics_step(int64_t world, double dt, int32_t substeps);
int64_t tenon_physics_create(int64_t world, int32_t shape, int32_t motion, double x, double y,
                             double z, double u, double v, double w, double mass, double friction,
                             double restitution);
int32_t tenon_physics_destroy(int64_t world, int64_t body);
int32_t tenon_physics_velocity(int64_t world, int64_t body, double x, double y, double z, double ax,
                               double ay, double az);
int32_t tenon_physics_impulse(int64_t world, int64_t body, double x, double y, double z);
int32_t tenon_physics_place(int64_t world, int64_t body, double x, double y, double z, double qx,
                            double qy, double qz, double qw);
double tenon_physics_read(int64_t world, int64_t body, int32_t field);
double tenon_physics_ray(int64_t world, double x, double y, double z, double dx, double dy,
                         double dz, int32_t layer);
int64_t tenon_physics_hit(int64_t world);
/* Sweep an upright capsule from its foot, height including both caps.
 * Returns the first fraction [0,1], -1 on miss and -2 on invalid arguments.
 * A zero delta tests penetration. A touching shape blocks only inward motion.
 * Contact fields 0..2 are the outward normal, 3 the initial penetration. */
double tenon_physics_sweep(int64_t world, double x, double y, double z, double dx, double dy,
                           double dz, double radius, double height, int32_t layer, int64_t ignore);
double tenon_physics_contact(int64_t world, int32_t field);

#ifdef __cplusplus
}
#endif
#endif
