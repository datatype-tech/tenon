#ifndef TENON_GALLERY_WORLD_H
#define TENON_GALLERY_WORLD_H
#include <math.h>
#include <string.h>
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
static uint32_t gallery_material(TenonRenderMaterialLibrary* library,
                                 TenonRenderVec3 color,
                                 TenonRenderVec3 emissive, float metallic,
                                 float roughness, float transmission)
{
    TenonRenderMaterialDesc desc = {0};
    desc.struct_size = sizeof(TenonRenderMaterialDesc);
    desc.base_color = color;
    desc.emissive = emissive;
    desc.metallic = metallic;
    desc.roughness = roughness;
    desc.ior = 1.5f;
    desc.transmission = transmission;
    uint32_t index = UINT32_MAX;
    if (tenon_render_material_library_add(library, &desc, &index) != TENON_OK) {
        return UINT32_MAX;
    }
    return index;
}
static uint32_t gallery_instance(TenonRenderGeometryLibrary* geometry,
                                 uint32_t mesh, TenonRenderVec3 position,
                                 TenonRenderVec3 scale,
                                 TenonRenderQuaternion rotation,
                                 uint32_t material, TenonRenderVec3 color)
{
    TenonRenderInstanceDesc desc = {0};
    desc.struct_size = sizeof(TenonRenderInstanceDesc);
    desc.transform.position = position;
    desc.transform.scale = scale;
    desc.transform.rotation = rotation;
    desc.mesh_index = mesh;
    desc.visibility_mask = 1;
    desc.base_color = color;
    desc.material_index = material;
    uint32_t index = 0;
    if (tenon_render_geometry_library_add_instance(geometry, &desc, &index) !=
        TENON_OK) {
        return UINT32_MAX;
    }
    return index;
}

static void gallery_obstacle(GalleryWorld* world, float x, float z,
                             float half_x, float half_z)
{
    if (world->obstacle_count >= 20) {
        return;
    }
    GalleryObstacle* obstacle = &world->obstacles[world->obstacle_count++];
    obstacle->min_x = x - half_x;
    obstacle->max_x = x + half_x;
    obstacle->min_z = z - half_z;
    obstacle->max_z = z + half_z;
}

static TenonRenderQuaternion gallery_identity(void)
{
    return (TenonRenderQuaternion){0.0f, 0.0f, 0.0f, 1.0f};
}
static TenonRenderQuaternion gallery_turn_x(float degrees)
{
    const float half = degrees * 0.00872664626f;
    return (TenonRenderQuaternion){sinf(half), 0.0f, 0.0f, cosf(half)};
}
static TenonRenderQuaternion gallery_turn_z(float degrees)
{
    const float half = degrees * 0.00872664626f;
    return (TenonRenderQuaternion){0.0f, 0.0f, sinf(half), cosf(half)};
}

static int gallery_world_create(GalleryWorld* world)
{
    memset(world, 0, sizeof(*world));
    TenonRenderGeometryLibraryDesc geometry_desc = {
        sizeof(TenonRenderGeometryLibraryDesc), 8, 64};
    TenonRenderMaterialLibraryDesc material_desc = {
        sizeof(TenonRenderMaterialLibraryDesc), 16};
    world->geometry = tenon_render_geometry_library_create(&geometry_desc);
    world->materials = tenon_render_material_library_create(&material_desc);
    if (world->geometry == NULL || world->materials == NULL) {
        return 0;
    }
    tenon_render_geometry_library_add_primitive(
        world->geometry, TENON_RENDER_PRIMITIVE_PLANE, 48.0f, &world->plane);
    tenon_render_geometry_library_add_primitive(
        world->geometry, TENON_RENDER_PRIMITIVE_CUBE, 1.0f, &world->cube);
    tenon_render_geometry_library_add_primitive(
        world->geometry, TENON_RENDER_PRIMITIVE_SPHERE, 2.0f, &world->sphere);
    tenon_render_geometry_library_add_primitive(
        world->geometry, TENON_RENDER_PRIMITIVE_TORUS, 2.8f, &world->torus);
    const TenonRenderVec3 no_light = {0, 0, 0};
    const TenonRenderVec3 stone_color = {0.34f, 0.31f, 0.26f};
    const TenonRenderVec3 plaster_color = {0.52f, 0.48f, 0.40f};
    world->plaster = gallery_material(
        world->materials, plaster_color, no_light, 0.0f, 0.86f, 0.0f);
    world->travertine = gallery_material(
        world->materials, (TenonRenderVec3){0.43f, 0.37f, 0.28f}, no_light,
        0.0f, 0.48f, 0.0f);
    world->wood = gallery_material(
        world->materials, (TenonRenderVec3){0.105f, 0.058f, 0.028f},
        no_light, 0.0f, 0.44f, 0.0f);
    world->chrome = gallery_material(
        world->materials, (TenonRenderVec3){0.96f, 0.93f, 0.87f}, no_light,
        1.0f, 0.055f, 0.0f);
    world->bronze = gallery_material(
        world->materials, (TenonRenderVec3){0.70f, 0.40f, 0.17f}, no_light,
        0.92f, 0.24f, 0.0f);
    world->ceramic = gallery_material(
        world->materials, (TenonRenderVec3){0.80f, 0.25f, 0.055f}, no_light,
        0.0f, 0.19f, 0.0f);
    world->greenery = gallery_material(
        world->materials, (TenonRenderVec3){0.055f, 0.20f, 0.035f}, no_light,
        0.0f, 0.80f, 0.0f);
    world->soil = gallery_material(
        world->materials, (TenonRenderVec3){0.045f, 0.033f, 0.022f}, no_light,
        0.0f, 0.92f, 0.0f);
    world->ember = gallery_material(
        world->materials, (TenonRenderVec3){0.22f, 0.10f, 0.04f},
        (TenonRenderVec3){3.6f, 1.5f, 0.45f}, 0.0f, 0.5f, 0.0f);
    const TenonRenderQuaternion upright = gallery_identity();
    gallery_instance(world->geometry, world->plane, (TenonRenderVec3){0, 0, 0},
                     (TenonRenderVec3){1, 1, 1}, upright, world->travertine,
                     stone_color);
    gallery_instance(world->geometry, world->cube,
                     (TenonRenderVec3){0, 0.12f, -4.25f},
                     (TenonRenderVec3){10.0f, 0.24f, 2.5f}, upright,
                     world->travertine, stone_color);
    gallery_instance(world->geometry, world->cube,
                     (TenonRenderVec3){-5.2f, 1.8f, -1.0f},
                     (TenonRenderVec3){0.30f, 3.6f, 9.0f}, upright,
                     world->plaster, plaster_color);
    gallery_instance(world->geometry, world->cube,
                     (TenonRenderVec3){5.2f, 0.65f, -1.0f},
                     (TenonRenderVec3){0.30f, 1.3f, 9.0f}, upright,
                     world->plaster, plaster_color);
    gallery_instance(world->geometry, world->cube,
                     (TenonRenderVec3){0, 3.35f, -4.4f},
                     (TenonRenderVec3){10.0f, 0.42f, 0.65f}, upright,
                     world->plaster, plaster_color);
    for (int column = 0; column < 3; ++column) {
        const float x = -3.35f + (float)column * 3.35f;
        gallery_instance(world->geometry, world->cube,
                         (TenonRenderVec3){x, 1.45f, -4.30f},
                         (TenonRenderVec3){0.48f, 2.8f, 0.48f}, upright,
                         world->travertine, stone_color);
        gallery_obstacle(world, x, -4.30f, 0.35f, 0.35f);
    }
    for (int beam = 0; beam < 5; ++beam) {
        const float x = -4.0f + (float)beam * 2.0f;
        gallery_instance(world->geometry, world->cube,
                         (TenonRenderVec3){x, 3.55f, -1.0f},
                         (TenonRenderVec3){0.20f, 0.16f, 8.4f}, upright,
                         world->wood, (TenonRenderVec3){0.10f, 0.06f, 0.03f});
    }
    gallery_instance(world->geometry, world->cube,
                     (TenonRenderVec3){0, 0.28f, -0.6f},
                     (TenonRenderVec3){2.1f, 0.56f, 2.1f}, upright,
                     world->travertine, stone_color);
    gallery_obstacle(world, 0, -0.6f, 1.05f, 1.05f);
    gallery_instance(world->geometry, world->sphere,
                     (TenonRenderVec3){0, 1.28f, -0.6f},
                     (TenonRenderVec3){0.76f, 0.76f, 0.76f}, upright,
                     world->chrome, (TenonRenderVec3){0.96f, 0.93f, 0.87f});
    gallery_instance(world->geometry, world->torus,
                     (TenonRenderVec3){-2.35f, 1.25f, -2.9f},
                     (TenonRenderVec3){0.92f, 0.92f, 0.92f},
                     gallery_turn_x(90.0f), world->bronze,
                     (TenonRenderVec3){0.70f, 0.40f, 0.17f});
    gallery_instance(world->geometry, world->cube,
                     (TenonRenderVec3){-3.65f, 0.32f, 0.55f},
                     (TenonRenderVec3){1.55f, 0.64f, 1.55f}, upright,
                     world->travertine, stone_color);
    gallery_obstacle(world, -3.65f, 0.55f, 0.78f, 0.78f);
    gallery_instance(world->geometry, world->cube,
                     (TenonRenderVec3){-3.65f, 0.66f, 0.55f},
                     (TenonRenderVec3){1.42f, 0.04f, 1.42f}, upright,
                     world->soil, (TenonRenderVec3){0.045f, 0.033f, 0.022f});
    gallery_instance(world->geometry, world->sphere,
                     (TenonRenderVec3){-3.95f, 1.12f, 0.35f},
                     (TenonRenderVec3){0.42f, 0.42f, 0.42f}, upright,
                     world->greenery, (TenonRenderVec3){0.055f, 0.20f, 0.035f});
    gallery_instance(world->geometry, world->cube,
                     (TenonRenderVec3){3.25f, 0.36f, -1.25f},
                     (TenonRenderVec3){2.3f, 0.14f, 0.72f}, upright,
                     world->wood, (TenonRenderVec3){0.10f, 0.06f, 0.03f});
    for (int leg = 0; leg < 2; ++leg) {
        const float x = 2.45f + (float)leg * 1.6f;
        gallery_instance(world->geometry, world->cube,
                         (TenonRenderVec3){x, 0.15f, -1.25f},
                         (TenonRenderVec3){0.12f, 0.30f, 0.55f}, upright,
                         world->wood, (TenonRenderVec3){0.10f, 0.06f, 0.03f});
    }
    gallery_obstacle(world, 3.25f, -1.25f, 1.2f, 0.45f);
    gallery_instance(world->geometry, world->sphere,
                     (TenonRenderVec3){2.45f, 0.60f, -1.25f},
                     (TenonRenderVec3){0.26f, 0.26f, 0.26f}, upright,
                     world->ceramic, (TenonRenderVec3){0.80f, 0.25f, 0.055f});
    gallery_instance(world->geometry, world->torus,
                     (TenonRenderVec3){-5.03f, 1.9f, -1.0f},
                     (TenonRenderVec3){1.15f, 1.15f, 1.15f},
                     gallery_turn_z(90.0f), world->bronze,
                     (TenonRenderVec3){0.70f, 0.40f, 0.17f});
    world->camera.struct_size = sizeof(TenonRenderCameraDesc);
    world->camera.position = (TenonRenderVec3){2.55f, 1.62f, 8.2f};
    world->camera.target = (TenonRenderVec3){-0.35f, 1.05f, -2.8f};
    world->camera.up = (TenonRenderVec3){0, 1, 0};
    world->camera.vertical_fov_degrees = 36.0f;
    world->camera.near_distance = 0.05f;
    world->camera.far_distance = 120.0f;
    world->camera.projection = TENON_RENDER_PROJECTION_PERSPECTIVE;
    world->sky.struct_size = sizeof(TenonRenderSky);
    world->sky.mode = TENON_RENDER_SKY_GRADIENT;
    world->sky.zenith_color = (TenonRenderVec3){0.055f, 0.16f, 0.40f};
    world->sky.horizon_color = (TenonRenderVec3){0.46f, 0.61f, 0.82f};
    world->sky.ground_color = (TenonRenderVec3){0.15f, 0.13f, 0.10f};
    world->sky.sun_direction = (TenonRenderVec3){0.52f, 0.68f, 0.40f};
    world->sky.sun_color = (TenonRenderVec3){1.0f, 0.90f, 0.75f};
    world->sky.sun_intensity = 5.2f;
    world->sky.sun_angular_radius_degrees = 1.8f;
    world->sky.horizon_exponent = 1.7f;
    world->lights[0].struct_size = sizeof(TenonRenderLight);
    world->lights[0].type = TENON_RENDER_LIGHT_DIRECTIONAL;
    world->lights[0].direction = (TenonRenderVec3){-0.52f, -0.68f, -0.40f};
    world->lights[0].color = (TenonRenderVec3){1.0f, 0.90f, 0.75f};
    world->lights[0].intensity = 4.6f;
    world->lights[0].angular_radius_degrees = 1.8f;
    world->lights[1].struct_size = sizeof(TenonRenderLight);
    world->lights[1].type = TENON_RENDER_LIGHT_DIRECTIONAL;
    world->lights[1].direction = (TenonRenderVec3){0.25f, -0.30f, -0.92f};
    world->lights[1].color = (TenonRenderVec3){0.52f, 0.70f, 1.0f};
    world->lights[1].intensity = 0.45f;
    world->lights[1].shadow_flags = TENON_RENDER_LIGHT_SHADOW_DISABLED;
    world->lights[2].struct_size = sizeof(TenonRenderLight);
    world->lights[2].type = TENON_RENDER_LIGHT_POINT;
    world->lights[2].position = (TenonRenderVec3){-3.8f, 2.4f, 1.9f};
    world->lights[2].color = (TenonRenderVec3){1.0f, 0.68f, 0.38f};
    world->lights[2].intensity = 5.0f;
    world->lights[2].range = 9.0f;
    world->lights[2].shadow_flags = TENON_RENDER_LIGHT_SHADOW_DISABLED;
    world->frame.struct_size = sizeof(TenonRenderFrameDesc);
    world->frame.geometry = world->geometry;
    world->frame.materials = world->materials;
    world->frame.camera = &world->camera;
    world->frame.lights = world->lights;
    world->frame.light_count = 3;
    world->frame.environment = (TenonRenderVec3){0.025f, 0.035f, 0.055f};
    world->frame.sky = &world->sky;
    world->frame.random_seed = 20261122;
    world->frame.exposure_ev = -0.45f;
    world->frame.max_path_depth = 8;
    world->frame.cluster_grid_x = 16;
    world->frame.cluster_grid_y = 9;
    world->frame.cluster_grid_z = 24;
    return 1;
}

static void gallery_world_destroy(GalleryWorld* world)
{
    tenon_render_material_library_destroy(world->materials);
    tenon_render_geometry_library_destroy(world->geometry);
    memset(world, 0, sizeof(*world));
}
#endif
