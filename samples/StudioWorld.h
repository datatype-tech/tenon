#ifndef TENON_STUDIO_WORLD_H
#define TENON_STUDIO_WORLD_H

#include <stdint.h>

#include <tenon/TenonEngine.h>

typedef struct StudioWorld {
    TenonRenderGeometryLibrary* geometry;
    TenonRenderMaterialLibrary* materials;
    TenonRenderCameraDesc camera;
    TenonRenderSky sky;
    TenonRenderLight lights[3];
    TenonRenderFrameDesc frame;
} StudioWorld;

int studio_world_create(StudioWorld* world);
void studio_world_orbit(StudioWorld* world, float degrees);
void studio_world_destroy(StudioWorld* world);

#endif
