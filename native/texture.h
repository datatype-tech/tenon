#ifndef TENON_TEXTURE_API_H
#define TENON_TEXTURE_API_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif

/* Scene-owned RGBA8 texture data. Slot 0 = base color, 1 = metallic/roughness,
 * 2 = emissive, 3 = tangent-space normal, 4 = ambient occlusion. Attaching copies the atlas into
 * the current frame. */
int64_t tenon_texture_create(void);
int32_t tenon_texture_load(int64_t atlas, int32_t material, int32_t slot, const char* path);
// Streamed mips. Advance returns 0 on error, 1 if unchanged, 2 on repack.
int32_t tenon_texture_stream(int64_t atlas, int32_t material, int32_t slot, const char* path);
int32_t tenon_texture_demand(int64_t atlas, int32_t material, int32_t pixels);
int32_t tenon_texture_focus(int64_t atlas, int32_t material, int32_t pixels, double u, double v,
                            double radius);
int32_t tenon_texture_project(int64_t atlas, int64_t frame, int32_t material, int32_t pixels,
                              double scale, double ax, double ay, double az, double tx, double bx,
                              double by, double bz, double ty, double cx, double cy, double cz, double tz);
int32_t tenon_texture_advance(int64_t atlas, int32_t kib, int32_t blocks);
int64_t tenon_texture_metric(int64_t atlas, int32_t key);
int32_t tenon_texture_level(int64_t atlas, int32_t material, int32_t slot);
/* Multiply the base map's alpha by the linear red channel of a matching image. */
int32_t tenon_texture_opacity(int64_t atlas, int32_t material, const char* path);
int32_t tenon_texture_filter(int64_t atlas);
/* Tangent normal scale (slot 3) or occlusion strength (slot 4). */
int32_t tenon_texture_gain(int64_t atlas, int32_t material, int32_t slot, double amount);
/* Scene-owned 2:1 linear Radiance HDR panorama, yaw in degrees and gain in stops. */
int32_t tenon_texture_dome(int64_t atlas, const char* path, double yaw, double ev);
/* Modes: 0 opaque, 1 cutout, 2 alpha blend. 1 = changed, 2 = unchanged. */
int32_t tenon_texture_alpha(int64_t atlas, int32_t material, int32_t mode, double opacity,
                            double cutoff);
/* Append at the first material reserved by this document in a combined scene. */
int32_t tenon_texture_read_gltf(int64_t atlas, int64_t document, const char* file, int32_t first);
int32_t tenon_texture_irradiance(int64_t atlas, const char* path, double weight);
int32_t tenon_texture_attach(int64_t atlas, int64_t frame);
// Release one atlas and preserve its pixel layout in a complete successor.
void tenon_texture_retire(int64_t previous, int64_t successor);
void tenon_texture_release(int64_t atlas);
/* Decode queue for Bid mip generation. Fields 0..2 are width, height and sRGB.
 * Pixel offsets are relative to this image and are packed little-endian RGBA8. */
int32_t tenon_texture_pending(int64_t atlas, int32_t field);
int64_t tenon_texture_read(int64_t atlas, int32_t index);
int32_t tenon_texture_write(int64_t atlas, int32_t index, int64_t value);
int32_t tenon_texture_commit(int64_t atlas);

#ifdef __cplusplus
}
#endif
#endif
