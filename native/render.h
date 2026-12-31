#ifndef TENON_RENDER_API_H
#define TENON_RENDER_API_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/** The Bid main thread owns each frame handle. Status calls return 1 on success. */

/** Backend 0 is the CPU reference, 1 Vulkan RT, 2 hardware-only Vulkan RT.
 * 3 Vulkan Compute, 4 hardware-only Vulkan Compute.
 * Positive values are handles. Zero indicates unsupported, -1 indicates failure. */
int64_t tenon_rt_create(int32_t backend, int32_t device_index);
/** Local editor only. A negative status opens the inherited request socket. */
int32_t tenon_rt_preview_step(int32_t status);
/** Active context, independent of enumeration. 0: CPU=0/RT=1/compute=3,
 * 1: PCI vendor, 2: VkPhysicalDeviceType, 3: device ID, 4: Vulkan version,
 * 5: vertex bytes written this render, 6: allocated vertex bytes. */
int64_t tenon_rt_device_info(int64_t id, int32_t field);
void tenon_rt_destroy(int64_t id);

/** Clear geometry, materials and lights before resubmitting a scene. */
int32_t tenon_rt_clear(int64_t id);
/** Detect a different scene submission and discard temporal state on camera cuts. */
int64_t tenon_rt_revision(int64_t id);
/** Assign one material to the contiguous triangles of a built-in primitive.
 * @return One on success, zero for geometry that requires a new submission.
 */
int32_t tenon_rt_rebind(int64_t id, int32_t object, int32_t material);
int32_t tenon_rt_texture_filter(int64_t id, int32_t taps);
int32_t tenon_rt_reset_history(int64_t id);
/** Allow generated presentations without discarding reconstruction or simulation history.
 * @param enabled One for gameplay, zero for a paused or non-interactive view.
 */
int32_t tenon_rt_interpolation(int64_t id, int32_t enabled);

/** Right and up include the projection scale. Lens distances are world units. */
int32_t tenon_rt_camera(int64_t id, int32_t ortho, double ox, double oy, double oz, double rx,
                        double ry, double rz, double ux, double uy, double uz, double fx, double fy,
                        double fz, double aperture, double focus, double near_clip,
                        double far_clip);
int32_t tenon_rt_sky(int64_t id, double zr, double zg, double zb, double hr, double hg, double hb,
                     double gr, double gg, double gb);

/** 0 = directional, 1 = point, 2 = spot. Inner and outer are cone cosines. */
int32_t tenon_rt_light(int64_t id, int32_t kind, double px, double py, double pz, double dx,
                       double dy, double dz, double r, double g, double b, double range,
                       double spread, double inner, double outer);

/** Material indices are zero based. Failure returns -1. */
int32_t tenon_rt_absorption(int64_t id, int32_t slot, double r, double g, double b,
                            double distance);
int32_t tenon_rt_material(int64_t id, double r, double g, double b, double metal, double rough,
                          double transmission, double ior, double er, double eg, double eb,
                          int32_t pattern, double scale, double pr, double pg, double pb,
                          double amount);

/** Revise an existing surface and its active map descriptors.
 * @return Material index, -1 on invalid input or -2 when vertex UVs need resubmission.
 */
int32_t tenon_rt_revise(int64_t id, int64_t atlas, int32_t slot, double r, double g, double b,
                        double metal, double rough, double transmission, double ior, double er,
                        double eg, double eb, int32_t pattern, double scale, double pr, double pg,
                        double pb, double amount);

/** World positions, outward vertex normals, then previous world positions.
 * Returns 1 on success, 2 for a collapsed float triangle (no write), 0 on error. */
int32_t tenon_rt_triangle(int64_t id, int32_t material, int32_t object, double ax, double ay,
                          double az, double bx, double by, double bz, double cx, double cy,
                          double cz, double anx, double any, double anz, double bnx, double bny,
                          double bnz, double cnx, double cny, double cnz, double pax, double pay,
                          double paz, double pbx, double pby, double pbz, double pcx, double pcy,
                          double pcz);

/** UV repeat count for parametric primitives. Zero keeps the existing planar projection. */
double tenon_rt_chart(int64_t id, int32_t material);
/** Override material coordinates of the last submitted triangle (world positions by default). */
int32_t tenon_rt_coordinates2(int64_t id, double ax, double ay, double az, double aw, double bx,
                              double by, double bz, double bw, double cx, double cy, double cz,
                              double cw);
int32_t tenon_rt_coordinates(int64_t id, double ax, double ay, double az, double bx, double by,
                             double bz, double cx, double cy, double cz);

/** begin returns 1 for Bid CPU tracing, 2 for Vulkan RT, 3 for Vulkan Compute dispatch and 0 on
 * error. */
int32_t tenon_rt_begin(int64_t id, int32_t width, int32_t height, int32_t samples, int32_t aa,
                       int32_t bounces, int32_t seed, int32_t denoise, double history);

/** Begin a configured DLSS frame without retaining a CPU copy of the input film.
 * Only the resolved beauty pass is readable. Use the normal begin for CPU post or AOVs. */
int32_t tenon_rt_begin_device(int64_t id, int32_t width, int32_t height, int32_t samples,
                              int32_t aa, int32_t bounces, int32_t seed);

/** Denoise mode 2 stores the filtered result separately until rays.resolve. */
int32_t tenon_rt_dispatch(int64_t id, int32_t denoise);

/** 0 = beauty, 1 depth, 2 motion, 3 normals, 4 albedo, 5 roughness, 6 specular distance, 7 ID. */
/** Capture interpolated RGB images preceding the current frame on its next presentation. */
int32_t tenon_rt_save_generated(int64_t id, const char* path);
int32_t tenon_rt_save(int64_t id, const char* path, int32_t channel, double exposure, int32_t tone);

/** Export the submitted pose and the resolved lighting, before screen-space effects. */
int32_t tenon_rt_snapshot(int64_t id, const char* directory);

/** Linear samples in top-left origin coordinates. Invalid requests return NaN. */
double tenon_rt_sample(int64_t id, int32_t x, int32_t y, int32_t channel, int32_t component);

#ifdef __cplusplus
}
#endif
#endif
