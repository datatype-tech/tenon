#ifndef TENON_SURFACE_DEMO_WORLD_H
#define TENON_SURFACE_DEMO_WORLD_H

#include <stdint.h>

#include <tenon/TenonEngine.h>

typedef struct SurfaceDemoWorld {
    TenonRenderGeometryLibrary* geometry;
    TenonRenderMaterialLibrary* materials;
    TenonRenderCameraDesc camera;
    TenonRenderSky sky;
    TenonRenderLight lights[3];
    TenonRenderFrameDesc frame;
} SurfaceDemoWorld;

int surface_demo_world_create(SurfaceDemoWorld* world);
void surface_demo_world_orbit(SurfaceDemoWorld* world, float degrees);
void surface_demo_world_destroy(SurfaceDemoWorld* world);

#endif
