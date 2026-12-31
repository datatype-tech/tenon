#ifndef TENON_TERRAIN_H
#define TENON_TERRAIN_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
/** Set the world, normal and previous transforms (slots 0, 1 and 2), then plan
 * one balanced quadtree. Supply only missing 9 x 9 sample pages in scan order.
 * A zero token starts a different source and discards old sample pages. */
/** Start a group of up to sixteen independent fields. The mask contains the
 * visible slots. Returns the shared page budget or -1 on an invalid request. */
int32_t tenon_terrain_batch(int64_t frame, int32_t mask);
/** Prepare linked fields without drawing, join their active cuts along
 * +X (axis 0) or +Z (axis 1), then finish each field exactly once. */
int32_t tenon_terrain_capacity(int64_t frame);
int32_t tenon_terrain_link(int64_t frame, int32_t a, int32_t b, int32_t axis);
/** Span endpoints are eighths of each local edge and can have opposite orientations. */
int32_t tenon_terrain_span(int64_t frame, int32_t a, int32_t b, int32_t axis, int32_t a0,
                           int32_t a1, int32_t b0, int32_t b1);
int32_t tenon_terrain_finish(int64_t frame, int32_t slot, int32_t material, int32_t object);
int32_t tenon_terrain_select(int64_t frame, int32_t slot);
int64_t tenon_terrain_info(int64_t frame, int32_t slot, int32_t key);
int32_t tenon_terrain_matrix(int64_t frame, int32_t slot, double xx, double xy, double xz,
                             double ox, double yx, double yy, double yz, double oy, double zx,
                             double zy, double zz, double oz);
int64_t tenon_terrain_plan(int64_t frame, int64_t token, int32_t cells, int32_t pages,
                           double extent, double low, double high, double error_pixels);
int32_t tenon_terrain_tile(int64_t frame, int32_t index, int32_t field);
int32_t tenon_terrain_vertex(int64_t frame, double height, double nx, double ny, double nz);
int32_t tenon_terrain_draw(int64_t frame, int32_t material, int32_t object);
int64_t tenon_terrain_metric(int64_t frame, int32_t field);
/** The Bid renderer supplies a cut, fills missing pages, then reads pinned samples. */
int32_t tenon_terrain_limit(int64_t frame);
int32_t tenon_terrain_request(int64_t frame, int32_t x, int32_t z, int32_t size);
int32_t tenon_terrain_load(int64_t frame, int32_t seams);
double tenon_terrain_read(int64_t frame, int32_t index, int32_t field);
#ifdef __cplusplus
}
#endif
#endif
