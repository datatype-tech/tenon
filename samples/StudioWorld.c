#include "StudioWorld.h"

#include <math.h>
#include <string.h>

static TenonRenderQuaternion axis_angle(TenonRenderVec3 axis, float degrees)
{
    const float half = degrees * 0.00872664626f;
    const float length = sqrtf(axis.x * axis.x + axis.y * axis.y + axis.z * axis.z);
    const float s = sinf(half) / (length > 0.0f ? length : 1.0f);
    return (TenonRenderQuaternion){axis.x * s, axis.y * s, axis.z * s, cosf(half)};
}

static uint32_t material(StudioWorld* world, TenonRenderVec3 color,
                         TenonRenderVec3 emissive, float metallic, float roughness,
                         float transmission)
{
    TenonRenderMaterialDesc desc = {0};
    desc.struct_size = sizeof(TenonRenderMaterialDesc);
    desc.base_color = color;
    desc.emissive = emissive;
    desc.metallic = metallic;
    desc.roughness = roughness;
    desc.ior = 1.52f;
    desc.transmission = transmission;
    uint32_t index = UINT32_MAX;
    if (tenon_render_material_library_add(world->materials, &desc, &index) != TENON_OK) {
        return UINT32_MAX;
    }
    return index;
}

static uint32_t put(StudioWorld* world, uint32_t mesh, TenonRenderVec3 position,
                    TenonRenderVec3 scale, TenonRenderQuaternion rotation,
                    uint32_t material_index, TenonRenderVec3 color)
{
    TenonRenderInstanceDesc desc = {0};
    desc.struct_size = sizeof(TenonRenderInstanceDesc);
    desc.transform.position = position;
    desc.transform.scale = scale;
    desc.transform.rotation = rotation;
    desc.mesh_index = mesh;
    desc.visibility_mask = 1;
    desc.base_color = color;
    desc.material_index = material_index;
    uint32_t index = 0;
    if (tenon_render_geometry_library_add_instance(world->geometry, &desc, &index) !=
        TENON_OK) {
        return UINT32_MAX;
    }
    return index;
}

int studio_world_create(StudioWorld* world)
{
    memset(world, 0, sizeof(*world));
    TenonRenderGeometryLibraryDesc geometry_desc = {
        sizeof(TenonRenderGeometryLibraryDesc), 4, 48};
    TenonRenderMaterialLibraryDesc material_desc = {
        sizeof(TenonRenderMaterialLibraryDesc), 8};
    world->geometry = tenon_render_geometry_library_create(&geometry_desc);
    world->materials = tenon_render_material_library_create(&material_desc);
    if (world->geometry == NULL || world->materials == NULL) {
        return 0;
    }

    uint32_t plane = 0, cube = 0, sphere = 0, torus = 0;
    tenon_render_geometry_library_add_primitive(
        world->geometry, TENON_RENDER_PRIMITIVE_PLANE, 64.0f, &plane);
    tenon_render_geometry_library_add_primitive(
        world->geometry, TENON_RENDER_PRIMITIVE_CUBE, 1.0f, &cube);
    tenon_render_geometry_library_add_primitive(
        world->geometry, TENON_RENDER_PRIMITIVE_SPHERE, 2.0f, &sphere);
    tenon_render_geometry_library_add_primitive(
        world->geometry, TENON_RENDER_PRIMITIVE_TORUS, 2.8f, &torus);

    const TenonRenderVec3 none = {0, 0, 0};
    const TenonRenderVec3 floor_color = {0.020f, 0.021f, 0.026f};
    const TenonRenderVec3 stone = {0.055f, 0.052f, 0.050f};
    const TenonRenderVec3 oak = {0.072f, 0.038f, 0.018f};
    const TenonRenderVec3 bronze = {0.58f, 0.33f, 0.13f};
    const uint32_t m_floor = material(world, floor_color, none, 0.0f, 0.46f, 0.0f);
    const uint32_t m_stone = material(world, stone, none, 0.0f, 0.52f, 0.0f);
    const uint32_t m_oak = material(world, oak, none, 0.0f, 0.34f, 0.0f);
    const uint32_t m_bronze = material(world, bronze, none, 0.94f, 0.20f, 0.0f);
    const uint32_t m_glass = material(world, (TenonRenderVec3){0.92f, 0.96f, 1.00f},
                                      none, 0.0f, 0.02f, 0.96f);
    if (m_floor == UINT32_MAX || m_stone == UINT32_MAX || m_oak == UINT32_MAX ||
        m_bronze == UINT32_MAX || m_glass == UINT32_MAX) {
        return 0;
    }

    const TenonRenderQuaternion upright = {0, 0, 0, 1};
    /* no floor at all: the block floats in the dark, silhouette over gradient */
    put(world, cube, (TenonRenderVec3){0, 0.20f, 0}, (TenonRenderVec3){1.35f, 0.40f, 1.35f},
        upright, m_stone, stone);
    put(world, cube, (TenonRenderVec3){0, 0.435f, 0}, (TenonRenderVec3){1.28f, 0.07f, 1.28f},
        upright, m_bronze, bronze);

    /* the joint again, but small, close and against black */
    put(world, cube, (TenonRenderVec3){-0.16f, 0.86f, 0.02f},
        (TenonRenderVec3){0.20f, 0.78f, 0.20f}, upright, m_oak, oak);
    put(world, cube, (TenonRenderVec3){-0.16f, 0.95f, 0.02f},
        (TenonRenderVec3){1.02f, 0.16f, 0.16f},
        axis_angle((TenonRenderVec3){0, 1, 0}, 18.0f), m_oak, oak);
    put(world, cube, (TenonRenderVec3){-0.16f, 0.72f, 0.02f},
        (TenonRenderVec3){0.16f, 0.16f, 0.72f},
        axis_angle((TenonRenderVec3){0, 1, 0}, 18.0f), m_oak, oak);
    put(world, cube, (TenonRenderVec3){0.16f, 1.09f, 0.02f},
        (TenonRenderVec3){0.16f, 0.10f, 0.10f},
        axis_angle((TenonRenderVec3){0, 1, 0}, 18.0f), m_oak,
        (TenonRenderVec3){0.095f, 0.050f, 0.024f});

    /* bronze ring standing on the block, glass sphere beside it */
    put(world, torus, (TenonRenderVec3){0.40f, 0.76f, -0.26f},
        (TenonRenderVec3){0.15f, 0.15f, 0.15f},
        axis_angle((TenonRenderVec3){1, 0, 0}, 90.0f), m_bronze, bronze);
    put(world, sphere, (TenonRenderVec3){-0.54f, 0.62f, 0.06f},
        (TenonRenderVec3){0.13f, 0.13f, 0.13f}, upright, m_glass,
        (TenonRenderVec3){0.92f, 0.96f, 1.00f});

    world->sky.struct_size = sizeof(TenonRenderSky);
    world->sky.mode = TENON_RENDER_SKY_GRADIENT;
    world->sky.zenith_color = (TenonRenderVec3){0.006f, 0.007f, 0.010f};
    world->sky.horizon_color = (TenonRenderVec3){0.030f, 0.034f, 0.047f};
    world->sky.ground_color = (TenonRenderVec3){0.004f, 0.004f, 0.005f};
    world->sky.sun_direction = (TenonRenderVec3){0.92f, 0.40f, -0.38f};
    world->sky.sun_color = (TenonRenderVec3){1.00f, 0.84f, 0.62f};
    world->sky.sun_intensity = 2.4f;
    world->sky.sun_angular_radius_degrees = 0.55f;
    world->sky.horizon_exponent = 3.0f;

    world->lights[0].struct_size = sizeof(TenonRenderLight);
    world->lights[0].type = TENON_RENDER_LIGHT_DIRECTIONAL;
    world->lights[0].direction = (TenonRenderVec3){-0.55f, -0.62f, -0.56f};
    world->lights[0].color = (TenonRenderVec3){1.00f, 0.84f, 0.62f};
    world->lights[0].intensity = 4.0f;
    world->lights[0].angular_radius_degrees = 0.55f;

    world->lights[1].struct_size = sizeof(TenonRenderLight);
    world->lights[1].type = TENON_RENDER_LIGHT_DIRECTIONAL;
    world->lights[1].direction = (TenonRenderVec3){0.30f, -0.22f, 0.93f};
    world->lights[1].color = (TenonRenderVec3){0.42f, 0.62f, 1.00f};
    world->lights[1].intensity = 1.5f;
    world->lights[1].shadow_flags = TENON_RENDER_LIGHT_SHADOW_DISABLED;

    world->lights[2].struct_size = sizeof(TenonRenderLight);
    world->lights[2].type = TENON_RENDER_LIGHT_POINT;
    world->lights[2].position = (TenonRenderVec3){0.18f, 1.05f, -0.30f};
    world->lights[2].color = (TenonRenderVec3){1.00f, 0.62f, 0.34f};
    world->lights[2].intensity = 1.4f;
    world->lights[2].range = 2.2f;
    world->lights[2].shadow_flags = TENON_RENDER_LIGHT_SHADOW_DISABLED;

    world->camera.struct_size = sizeof(TenonRenderCameraDesc);
    world->camera.position = (TenonRenderVec3){1.72f, 1.04f, 2.12f};
    world->camera.target = (TenonRenderVec3){0.00f, 0.70f, 0.00f};
    world->camera.up = (TenonRenderVec3){0, 1, 0};
    world->camera.vertical_fov_degrees = 28.0f;
    world->camera.near_distance = 0.02f;
    world->camera.far_distance = 80.0f;
    world->camera.projection = TENON_RENDER_PROJECTION_PERSPECTIVE;

    world->frame.struct_size = sizeof(TenonRenderFrameDesc);
    world->frame.geometry = world->geometry;
    world->frame.materials = world->materials;
    world->frame.camera = &world->camera;
    world->frame.lights = world->lights;
    world->frame.light_count = 3;
    world->frame.environment = (TenonRenderVec3){0.010f, 0.011f, 0.014f};
    world->frame.sky = &world->sky;
    world->frame.random_seed = 20261129;
    world->frame.exposure_ev = 0.75f;
    world->frame.max_path_depth = 10;
    world->frame.cluster_grid_x = 12;
    world->frame.cluster_grid_y = 7;
    world->frame.cluster_grid_z = 12;
    return 1;
}

void studio_world_orbit(StudioWorld* world, float degrees)
{
    const float radius = sqrtf(world->camera.position.x * world->camera.position.x +
                               world->camera.position.z * world->camera.position.z);
    const float base = atan2f(world->camera.position.z, world->camera.position.x);
    const float angle = base + degrees * 0.017453292f;
    world->camera.position.x = cosf(angle) * radius;
    world->camera.position.z = sinf(angle) * radius;
}

void studio_world_destroy(StudioWorld* world)
{
    tenon_render_material_library_destroy(world->materials);
    tenon_render_geometry_library_destroy(world->geometry);
    memset(world, 0, sizeof(*world));
}
