#pragma once

#include "tenon/render/RenderTypes.h"

#ifdef __cplusplus
extern "C" {
#endif

#define TENON_RENDER_INVALID_MATERIAL UINT32_MAX

/* Metallic-roughness PBR material. Colors are linear radiance/reflectance.
 * `transmission` blends a dielectric surface toward glass; `ior` is the
 * dielectric index of refraction. Instances without a material library keep
 * using their base color as a Lambertian surface. */
typedef struct TenonRenderMaterialDesc {
    uint32_t struct_size;
    TenonRenderVec3 base_color;
    TenonRenderVec3 emissive;
    float metallic;
    float roughness;
    float ior;
    float transmission;
    uint32_t double_sided;
    /* Procedural surface detail. There are no texture samples yet, so the
     * renderer shapes the surface from a pattern evaluated in world space:
     * 0 none, 1 wood grain, 2 stone speckle, 3 floor tile, 4 brushed metal.
     * `surface_scale` is one pattern repeat in world units; 0 selects the
     * pattern default. */
    uint32_t surface;
    float surface_scale;
    const char* debug_name;
} TenonRenderMaterialDesc;

typedef struct TenonRenderMaterialLibraryDesc {
    uint32_t struct_size;
    uint32_t max_materials;
} TenonRenderMaterialLibraryDesc;

typedef struct TenonRenderMaterialLibrary TenonRenderMaterialLibrary;

TENON_API TenonRenderMaterialLibrary* tenon_render_material_library_create(
    const TenonRenderMaterialLibraryDesc* desc);
TENON_API void tenon_render_material_library_destroy(
    TenonRenderMaterialLibrary* library);
TENON_API TenonResult tenon_render_material_library_add(
    TenonRenderMaterialLibrary* library, const TenonRenderMaterialDesc* desc,
    uint32_t* out_material_index);
TENON_API TenonResult tenon_render_material_library_update(
    TenonRenderMaterialLibrary* library, uint32_t material_index,
    const TenonRenderMaterialDesc* desc);
/* `debug_name` is always null: material names are input-only and the library
 * does not expose borrowed string pointers. */
TENON_API TenonResult tenon_render_material_library_get(
    const TenonRenderMaterialLibrary* library, uint32_t material_index,
    TenonRenderMaterialDesc* out_desc);

#ifdef __cplusplus
}
#endif
