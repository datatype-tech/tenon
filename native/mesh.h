#ifndef TENON_MESH_API_H
#define TENON_MESH_API_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif

/** An indexed copy of the local mesh belongs to one frame. Replacing its
 * topology changes the token, including across unrelated scenes. */
/** Call after applying the camera. 2 requests a new visibility selection. */
int32_t tenon_mesh_view(int64_t frame, int32_t width, int32_t height, double error_pixels);
int64_t tenon_mesh_metric(int64_t frame, int32_t slot);
/** 0 Bid ray stream, 1 native ray tracing, 2 Bid selection with indexed ray tracing. */
int32_t tenon_mesh_accelerated(void);
double tenon_mesh_budget(int64_t frame, int32_t height);
int32_t tenon_mesh_record(int64_t frame, int32_t source, int32_t leaves, int32_t emitted,
                          int32_t simplified, int32_t animated, int32_t built, int32_t removed,
                          int32_t outside);
int64_t tenon_mesh_token(int64_t frame);
int64_t tenon_mesh_allocate(int64_t frame, int32_t vertices, int32_t faces);
int32_t tenon_mesh_vertex_uvs(int64_t frame, int32_t index, double x, double y, double z, double nx,
                              double ny, double nz, double u, double v, double u1, double v1,
                              double px, double py, double pz, int32_t animated);
int32_t tenon_mesh_vertex(int64_t frame, int32_t index, double x, double y, double z, double nx,
                          double ny, double nz, double u, double v, double px, double py, double pz,
                          int32_t animated);
int32_t tenon_mesh_face(int64_t frame, int32_t index, int32_t a, int32_t b, int32_t c);
int32_t tenon_mesh_matrix(int64_t frame, int32_t slot, double xx, double xy, double xz, double ox,
                          double yx, double yy, double yz, double oy, double zx, double zy,
                          double zz, double oz);
int32_t tenon_mesh_submit(int64_t frame, int32_t start, int32_t end, int32_t material,
                          int32_t object);
#ifdef __cplusplus
}
#endif
#endif
