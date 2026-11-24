#ifndef TENON_GALLERY_WORLD_H
#define TENON_GALLERY_WORLD_H

#include <stdint.h>

#include <tenon/TenonEngine.h>

typedef struct GalleryObstacle {
    float min_x;
    float min_z;
    float max_x;
    float max_z;
} GalleryObstacle;

typedef struct GalleryWorld {
    TenonRenderGeometryLibrary* geometry;
    TenonRenderMaterialLibrary* materials;
    TenonRenderCameraDesc camera;
    TenonRenderSky sky;
    TenonRenderLight lights[3];
    TenonRenderFrameDesc frame;
    uint32_t plane;
    uint32_t cube;
    uint32_t sphere;
    uint32_t torus;
    uint32_t plaster;
    uint32_t travertine;
    uint32_t wood;
    uint32_t chrome;
    uint32_t bronze;
    uint32_t ceramic;
    uint32_t greenery;
    uint32_t soil;
    uint32_t ember;
    GalleryObstacle obstacles[20];
    uint32_t obstacle_count;
} GalleryWorld;

TenonRenderQuaternion gallery_identity(void);
uint32_t gallery_material(TenonRenderMaterialLibrary* library,
                          TenonRenderVec3 color, TenonRenderVec3 emissive,
                          float metallic, float roughness,
                          float transmission);
uint32_t gallery_instance(TenonRenderGeometryLibrary* geometry, uint32_t mesh,
                          TenonRenderVec3 position, TenonRenderVec3 scale,
                          TenonRenderQuaternion rotation, uint32_t material,
                          TenonRenderVec3 color);
int gallery_world_create(GalleryWorld* world);
void gallery_world_destroy(GalleryWorld* world);

#endif
