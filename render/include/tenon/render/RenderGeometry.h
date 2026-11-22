#pragma once

#include "tenon/render/RenderTypes.h"

#ifdef __cplusplus
extern "C" {
#endif

/* Descriptors are copied. Mesh/instance indices are scoped to their library,
 * stable for its lifetime, and never reused. Meshes are immutable after upload. */
typedef struct TenonRenderVertex {
    TenonRenderVec3 position;
    TenonRenderVec3 normal;
    float uv[2];
} TenonRenderVertex;

typedef struct TenonRenderMeshDesc {
    uint32_t struct_size;
    const TenonRenderVertex* vertices;
    uint32_t vertex_count;
    const uint32_t* indices;
    uint32_t index_count;
    const char* debug_name;
} TenonRenderMeshDesc;

typedef struct TenonRenderInstanceDesc {
    uint32_t struct_size;
    TenonRenderTransform transform;
    uint32_t mesh_index;
    uint32_t visibility_mask; /* 0 hides the instance, 1..255 enables visibility. */
    TenonRenderVec3 base_color; /* Linear RGB reflectance, each component 0..1. */
    const char* debug_name;
    uint32_t material_index; /* UINT32_MAX uses base_color; otherwise a material. */
} TenonRenderInstanceDesc;

typedef struct TenonRenderGeometryLibraryDesc {
    uint32_t struct_size;
    uint32_t max_meshes;
    uint32_t max_instances;
} TenonRenderGeometryLibraryDesc;

typedef struct TenonRenderGeometryLibrary TenonRenderGeometryLibrary;
typedef enum TenonRenderPrimitive {
    TENON_RENDER_PRIMITIVE_TRIANGLE = 1,
    TENON_RENDER_PRIMITIVE_CUBE = 2,
    TENON_RENDER_PRIMITIVE_PLANE = 3,
    TENON_RENDER_PRIMITIVE_SPHERE = 4,
    TENON_RENDER_PRIMITIVE_TORUS = 5
} TenonRenderPrimitive;

TENON_API TenonRenderGeometryLibrary* tenon_render_geometry_library_create(
    const TenonRenderGeometryLibraryDesc* desc);
TENON_API void tenon_render_geometry_library_destroy(TenonRenderGeometryLibrary* library);
TENON_API TenonResult tenon_render_geometry_library_add_mesh(
    TenonRenderGeometryLibrary* library, const TenonRenderMeshDesc* desc,
    uint32_t* out_mesh_index);
TENON_API TenonResult tenon_render_geometry_library_add_primitive(
    TenonRenderGeometryLibrary* library, TenonRenderPrimitive primitive,
    float size, uint32_t* out_mesh_index);
TENON_API TenonResult tenon_render_geometry_library_add_instance(
    TenonRenderGeometryLibrary* library, const TenonRenderInstanceDesc* desc,
    uint32_t* out_instance_index);
TENON_API TenonResult tenon_render_geometry_library_update_instance(
    TenonRenderGeometryLibrary* library, uint32_t instance_index,
    const TenonRenderTransform* transform);
TENON_API TenonResult tenon_render_geometry_library_set_instance_visibility(
    TenonRenderGeometryLibrary* library, uint32_t instance_index,
    uint32_t visibility_mask);

#ifdef __cplusplus
}
#endif
