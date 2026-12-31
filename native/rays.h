#ifndef TENON_RAYS_API_H
#define TENON_RAYS_API_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif

/** Embree 4 scalar ray queries, packed frame and attachment access.
 * The calling Bid thread owns a frame, including the last hit's attributes.
 * Sources 0/1 read current/previous input, 2/3 read current/previous resolved color. */
int32_t tenon_rays_bake(int64_t id, const char* path, int32_t w, int32_t h, int32_t d, int32_t rays,
                        double ax, double ay, double az, double bx, double by, double bz);
double tenon_rays_irradiance(int64_t id, double x, double y, double z, double nx, double ny,
                             double nz);
int32_t tenon_rays_prepare(int64_t id);
int32_t tenon_rays_secondary(int64_t id);
/** 0 failed, 1 accelerated pass complete, 2 Embree ready for Bid gather. */
int32_t tenon_rays_probes(int64_t id, int32_t spacing, int32_t samples);
/** Two cascades of world-space probes. Statistics are total, reused,
 * regenerated and primary transport rays on the most recent update. */
int32_t tenon_rays_radiance(int64_t id, int32_t spacing, int32_t samples);
int32_t tenon_rays_relight(int64_t id, int32_t spacing, int32_t samples, int32_t budget);
int32_t tenon_rays_grid(int64_t id, int32_t field);
int32_t tenon_rays_preview(int64_t id);
double tenon_rays_cast(int64_t id, double ox, double oy, double oz, double dx, double dy, double dz,
                       double near_limit, double far_limit, int32_t detail);
int32_t tenon_rays_blocked(int64_t id, double ox, double oy, double oz, double dx, double dy,
                           double dz, double near_limit, double far_limit);
double tenon_rays_hit(int64_t id, int32_t component);
double tenon_rays_vertex(int64_t id, int32_t index, int32_t field);
double tenon_rays_mapping(int64_t id, int32_t material, int32_t slot, int32_t field);
/** Return 1 only for materials referenced by an accepted triangle on this frame. */
int32_t tenon_rays_material_used(int64_t id, int32_t material);
int64_t tenon_rays_map_info(int64_t id, int32_t material, int32_t slot, int32_t field);
/** Field zero is panorama width, 1..3 read the last RGB or sampled direction. */
void tenon_rays_dome_probes(int64_t id);
double tenon_rays_dome(int64_t id, int32_t field);
double tenon_rays_dome_color(int64_t id, double x, double y, double z, double roughness);
double tenon_rays_dome_pdf(int64_t id, double x, double y, double z, double u, double v);
int64_t tenon_rays_page(int64_t id, int32_t level, int32_t page);
int64_t tenon_rays_texel(int64_t id, int32_t index);
double tenon_rays_camera(int64_t id, int32_t previous, int32_t field);
int32_t tenon_rays_mode(int64_t id);
int32_t tenon_rays_pixel(int64_t id, int32_t index, double r, double g, double b, double z,
                         double nx, double ny, double nz, double rough, double ar, double ag,
                         double ab, double distance, double u, double v, double object,
                         double previous);
double tenon_rays_read(int64_t id, int32_t index, int32_t component, int32_t source);
int32_t tenon_rays_rgb(int64_t id, int32_t index, int32_t buffer, double r, double g, double b);
void tenon_rays_photo(int64_t id);
void tenon_rays_live_glass(int64_t id);
int32_t tenon_rays_atrous(int64_t id);
int32_t tenon_rays_shutter(int64_t id, double degrees);
int32_t tenon_rays_lens(int64_t id, double power, double inverse);
int32_t tenon_rays_resolve(int64_t id);
/** Optional, separate linear RGB output. Row-major writes must cover every pixel. */
int32_t tenon_rays_jitter(int64_t id, double x, double y, int32_t retain);
int32_t tenon_rays_device_target(int64_t id, int32_t width, int32_t height, double exposure,
                                 int32_t tone);
int32_t tenon_rays_target(int64_t id, int32_t width, int32_t height);
int32_t tenon_rays_reduce(int64_t id, int32_t ratio);
int32_t tenon_rays_output(int64_t id, int32_t index, double r, double g, double b);
int32_t tenon_rays_finish(int64_t id, int32_t success);

#ifdef __cplusplus
}
#endif
#endif
