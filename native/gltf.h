#ifndef TENON_GLTF_API_H
#define TENON_GLTF_API_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif

/** One synchronous reader on the main thread. Bid copies the selected scene
 * and closes the document before rendering. Node indices are parent-first.
 * select_part returns the glTF mode (4, 5, 6), or -1. Components 0..5 are
 * position and optional normal. Fields 6..7 are UV0. Missing normals are all zero. */
int64_t tenon_gltf_open(const char* path);
int64_t tenon_gltf_origin(int64_t id);
void tenon_gltf_close(int64_t id);
int32_t tenon_gltf_nodes(int64_t id);
int32_t tenon_gltf_parent(int64_t id, int32_t node);
int32_t tenon_gltf_name_byte(int64_t id, int32_t node, int32_t offset);
double tenon_gltf_transform(int64_t id, int32_t node, int32_t element);
double tenon_gltf_camera(int64_t id, int32_t node, int32_t field);
double tenon_gltf_light(int64_t id, int32_t node, int32_t field);
int32_t tenon_gltf_materials(int64_t id);
double tenon_gltf_material(int64_t id, int32_t index, int32_t field);
int32_t tenon_gltf_parts(int64_t id, int32_t node);
int32_t tenon_gltf_select_part(int64_t id, int32_t node, int32_t part);
int32_t tenon_gltf_part_material(int64_t id);
int32_t tenon_gltf_vertices(int64_t id);
double tenon_gltf_component(int64_t id, int32_t vertex, int32_t field);
int32_t tenon_gltf_indices(int64_t id);
int32_t tenon_gltf_index(int64_t id, int32_t offset);

#ifdef __cplusplus
}
#endif
#endif
