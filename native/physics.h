#ifndef TENON_PHYSICS_API_H
#define TENON_PHYSICS_API_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif

/** Physics world and body handles, used on the owning simulation thread.
 * shape 0 box (full extents), 1 sphere (radius), 2 capsule (radius, cylinder length).
 * motion 0 static, 1 dynamic, 2 kinematic. Ray fraction in [0,1], -1 on miss. */
int64_t tenon_physics_open(double gx, double gy, double gz);
/** 0 selects the default, 1 the shared C solver, 2 Jolt. Unavailable choices fail. */
int64_t tenon_physics_open_backend(int32_t mode, double gx, double gy, double gz);
int32_t tenon_physics_backend(int64_t world);
void tenon_physics_close(int64_t world);
int32_t tenon_physics_step(int64_t world, double dt, int32_t substeps);
int64_t tenon_physics_create(int64_t world, int32_t shape, int32_t motion, double x, double y,
                             double z, double u, double v, double w, double mass, double friction,
                             double restitution);
/** Stage one static heightfield per world. The x and z axes are full,
 * signed horizontal spans. Supply (cells+1)^2 local Y offsets in row order.
 * A new begin discards the prior draft. Finish consumes it on all paths. */
int32_t tenon_physics_ground_begin(int64_t world, int32_t cells, double x, double y, double z,
                                   double xx, double xz, double zx, double zz, double friction,
                                   double bounce);
int32_t tenon_physics_ground_add(int64_t world, double y);
int64_t tenon_physics_ground_finish(int64_t world);
int32_t tenon_physics_destroy(int64_t world, int64_t body);
int32_t tenon_physics_velocity(int64_t world, int64_t body, double x, double y, double z, double ax,
                               double ay, double az);
int32_t tenon_physics_impulse(int64_t world, int64_t body, double x, double y, double z);
int32_t tenon_physics_place(int64_t world, int64_t body, double x, double y, double z, double qx,
                            double qy, double qz, double qw);
/** Read position (0..2), quaternion (3..6), linear velocity (7..9), angular
 * velocity (10..12) or motion type (13). Invalid handles and fields return NaN.
 */
double tenon_physics_read(int64_t world, int64_t body, int32_t field);
/** Connect two existing bodies. The initial joint frames are defined in world space.
 * @param type 0 ball, 1 weld, 2 hinge, 3 slider, 4 distance, 5 swing and twist.
 * @param collide Set to one to enable contact between the two bodies.
 * @param x First anchor X (and the common pivot except for a distance joint).
 * @param u Axis X, or second anchor X for a distance joint.
 * @param low Lower signed limit, in metres or radians.
 * @param high Upper signed limit, in metres or radians.
 * @param cone Maximum swing angle in radians.
 * @return A positive world-local joint handle, or zero on invalid configuration.
 */
int64_t tenon_physics_joint(int64_t world, int64_t a, int64_t b, int32_t type, int32_t collide,
                            double x, double y, double z, double u, double v, double w, double low,
                            double high, double cone);
int32_t tenon_physics_unlink(int64_t world, int64_t joint);
/** Drive a hinge or slider. Modes are 0 off, 1 velocity, 2 position servo.
 * Limit is torque in N·m or force in N. Frequency is in Hz, damping is a ratio. */
int32_t tenon_physics_drive(int64_t world, int64_t joint, int32_t mode, double target, double limit,
                            double frequency, double damping);
/** Field 0 returns the joint coordinate. Field 1 measures the latest linear
 * reaction in N. Field 2 is twist for a swing joint. Invalid reads return NaN. */
double tenon_physics_joint_read(int64_t world, int64_t joint, int32_t field);

double tenon_physics_ray(int64_t world, double x, double y, double z, double dx, double dy,
                         double dz, int32_t layer);
int64_t tenon_physics_hit(int64_t world);
/** Sweep an upright capsule from its foot, height including both caps.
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
