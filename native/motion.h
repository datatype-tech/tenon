#ifndef TENON_MOTION_API_H
#define TENON_MOTION_API_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif

/** Read-only cgltf accessors. Track fields: node, path, interpolation, input, output.
 * attribute kind: position, normal, JOINTS_0, WEIGHTS_0, JOINTS_1, WEIGHTS_1.
 * Local fields: translation XYZ, rotation XYZW, scale XYZ, has_matrix flag. */
int32_t tenon_motion_clips(int64_t id);
int32_t tenon_motion_name_byte(int64_t id, int32_t clip, int32_t node, int32_t target,
                               int32_t offset);
int32_t tenon_motion_tracks(int64_t id, int32_t clip);
int32_t tenon_motion_track(int64_t id, int32_t clip, int32_t channel, int32_t field);
int32_t tenon_motion_count(int64_t id, int32_t accessor);
int32_t tenon_motion_width(int64_t id, int32_t accessor);
double tenon_motion_value(int64_t id, int32_t accessor, int32_t element, int32_t field);
double tenon_motion_local(int64_t id, int32_t node, int32_t field);
int32_t tenon_motion_joints(int64_t id, int32_t node);
int32_t tenon_motion_joint(int64_t id, int32_t node, int32_t index);
int32_t tenon_motion_inverse_bind(int64_t id, int32_t node);
int32_t tenon_motion_targets(int64_t id, int32_t node);
double tenon_motion_weight(int64_t id, int32_t node, int32_t target);
int32_t tenon_motion_attribute(int64_t id, int32_t node, int32_t part, int32_t target,
                               int32_t kind);

/** Begin a synchronous body solve in the root parent's coordinates. All indices
 * belong to this submission on the calling thread. No scene or pose is retained. */
int32_t tenon_motion_start(int32_t iterations, double travel, double pull, double tolerance);
int32_t tenon_motion_limb(int32_t parent, double x, double y, double z, double qx, double qy,
                          double qz, double qw, double stiffness, double angle);
/** Constrain XYZ components of a local rotation vector relative to the submitted animation.
 * @param node A previously submitted joint. Set its limits only once, before sending pins.
 * @param lx Lower X limit in radians, in [-pi, 0]. Y and Z follow the same convention.
 * @param hx Upper X limit in radians, in [0, pi]. A pair of zeros locks the axis.
 */
int32_t tenon_motion_axes(int32_t node, double lx, double ly, double lz, double hx, double hy,
                          double hz);
int32_t tenon_motion_pin(int32_t node, double x, double y, double z, double weight, int32_t bend,
                         double px, double py, double pz, int32_t lock);
int32_t tenon_motion_fit(void);
double tenon_motion_result(int32_t node, int32_t field);
double tenon_motion_gap(int32_t goal);

#ifdef __cplusplus
}
#endif
#endif
