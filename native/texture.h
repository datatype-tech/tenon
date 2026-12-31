#ifndef TENON_TEXTURE_API_H
#define TENON_TEXTURE_API_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif

/** Scene-owned RGBA8 texture data. Slot 0 = base color, 1 = metallic/roughness,
 * 2 = emissive, 3 = tangent-space normal, 4 = ambient occlusion. Attaching copies the atlas into
 * the current frame. */
int64_t tenon_texture_create(void);
/** Store the initial slot of a material declaration. Reject invalid and self references. */
int32_t tenon_texture_define(int64_t atlas, int32_t target, int32_t slot, int32_t source);
/** Use an authored map from another material without duplicating image data.
 * @param source Material with a static or streamed image, or -1 to restore the initial level binding.
 * @return 0 on failure, 1 on change, 2 when unchanged.
 */
int32_t tenon_texture_route(int64_t atlas, int32_t target, int32_t slot, int32_t source);
int32_t tenon_texture_load(int64_t atlas, int32_t material, int32_t slot, const char* path);
/** Bind a square RRGGBB text grid to a free base color slot for mip generation. */
int32_t tenon_texture_grid(int64_t atlas, int32_t material, int32_t side, const char* rgb);
/** Bind RRGGBB plus linear roughness and metal bytes to two free material slots. */
int32_t tenon_texture_layers(int64_t atlas, int32_t material, int32_t side, const char* data);
/** Submit nodes in dependency order. Index one starts a new program owned by this atlas. */
int32_t tenon_texture_node(int64_t atlas, int32_t index, const char* name, int32_t a, int32_t b,
                           int32_t c, double x, double y, double z);
/** Expose the last scalar or color constant by name for runtime material instances. */
int32_t tenon_texture_label(int64_t atlas, int32_t index, const char* name);
/** Return 1 for a scalar, 3 for RGB or 0 for a missing or disconnected node. */
int32_t tenon_texture_input(int64_t atlas, int32_t material, const char* name);
/** Read a committed scalar (0) or RGB component (1..3). Staged changes remain invisible. */
double tenon_texture_value(int64_t atlas, int32_t material, const char* name, int32_t component,
                           double fallback);
/** Queue a named graph edit. A bad value discards the material's pending edits.
 * @param width Use 1 for a scalar, 3 for linear RGB and 4..6 for red, green or blue alone.
 * Use 0 to restore one node or all if name is empty.
 */
int32_t tenon_texture_stage(int64_t atlas, int32_t material, const char* name, int32_t width,
                            double x, double y, double z);
/** Apply one batch atomically, or discard it when commit is zero.
 * @return 0 on failure, 1 on repaint, 2 if unchanged.
 */
int32_t tenon_texture_apply(int64_t atlas, int32_t material, int32_t commit);
/** Generate the connected maps and enqueue their mip chains. Zero means an unused output. */
int32_t tenon_texture_bake(int64_t atlas, int32_t material, int32_t size, int32_t color,
                           int32_t metallic, int32_t roughness, int32_t emission, int32_t height,
                           int32_t occlusion, int32_t opacity);
/** Streamed mips. Advance returns 0 on error, 1 if unchanged, 2 on repack. */
int32_t tenon_texture_stream(int64_t atlas, int32_t material, int32_t slot, const char* path);
/** Enable per-page feedback for a tiled material before the first advance. */
int32_t tenon_texture_feedback(int64_t atlas, int32_t material);
int32_t tenon_texture_demand(int64_t atlas, int32_t material, int32_t pixels);
int32_t tenon_texture_focus(int64_t atlas, int32_t material, int32_t pixels, double u, double v,
                            double radius);
int32_t tenon_texture_project(int64_t atlas, int64_t frame, int32_t material, int32_t pixels,
                              double scale, double ax, double ay, double az, double tx, double bx,
                              double by, double bz, double ty, double cx, double cy, double cz,
                              double tz);
int32_t tenon_texture_advance(int64_t atlas, int32_t kib, int32_t blocks);
int64_t tenon_texture_metric(int64_t atlas, int32_t key);
/** @return Finest resident level of the currently selected TVT image, or -1 for a static slot. */
int32_t tenon_texture_level(int64_t atlas, int32_t material, int32_t slot);
/** Multiply the base map's alpha by the linear red channel of a matching image. */
int32_t tenon_texture_opacity(int64_t atlas, int32_t material, const char* path);
int32_t tenon_texture_filter(int64_t atlas);
/** Tangent normal scale (slot 3) or occlusion strength (slot 4). */
int32_t tenon_texture_gain(int64_t atlas, int32_t material, int32_t slot, double amount);
/** Scene-owned 2:1 linear Radiance HDR panorama, yaw in degrees and gain in stops. */
int32_t tenon_texture_dome(int64_t atlas, const char* path, double yaw, double ev);
/** Modes: 0 opaque, 1 cutout, 2 alpha blend. 1 = changed, 2 = unchanged. */
int32_t tenon_texture_alpha(int64_t atlas, int32_t material, int32_t mode, double opacity,
                            double cutoff);
/** Append at the first material reserved by this document in a combined scene. */
int32_t tenon_texture_read_gltf(int64_t atlas, int64_t document, const char* file, int32_t first);
int32_t tenon_texture_irradiance(int64_t atlas, const char* path, double weight);
int32_t tenon_texture_attach(int64_t atlas, int64_t frame);
/** Release one atlas and preserve its pixel layout in a complete successor. */
void tenon_texture_retire(int64_t previous, int64_t successor);
void tenon_texture_release(int64_t atlas);
/** Decode queue for Bid mip generation. Fields 0..2 are width, height and sRGB.
 * Pixel offsets are relative to this image and are packed little-endian RGBA8. */
int32_t tenon_texture_pending(int64_t atlas, int32_t field);
int64_t tenon_texture_read(int64_t atlas, int32_t index);
int32_t tenon_texture_write(int64_t atlas, int32_t index, int64_t value);
int32_t tenon_texture_commit(int64_t atlas);

#ifdef __cplusplus
}
#endif
#endif
