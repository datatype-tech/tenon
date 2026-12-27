#ifndef TENON_MOTION_API_H
#define TENON_MOTION_API_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif

/* Read-only cgltf accessors. Track fields: node, path, interpolation, input, output.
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

#ifdef __cplusplus
}
#endif
#endif
