#ifndef TENON_JOINERY_DEMO_WORLD_H
#define TENON_JOINERY_DEMO_WORLD_H

#include <stdint.h>

#include <tenon/TenonEngine.h>

typedef struct JoineryDemoWorld {
    TenonRenderGeometryLibrary* geometry;
    TenonRenderMaterialLibrary* materials;
    TenonRenderCameraDesc camera;
    TenonRenderSky sky;
    TenonRenderLight lights[3];
    TenonRenderFrameDesc frame;
} JoineryDemoWorld;

int joinery_demo_world_create(JoineryDemoWorld* world);
void joinery_demo_world_destroy(JoineryDemoWorld* world);

#endif
