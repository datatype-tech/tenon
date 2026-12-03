#include "SurfaceDemoWorld.h"

#include <math.h>
#include <string.h>

enum Surface {
    SURFACE_NONE = 0,
    SURFACE_WOOD = 1,
    SURFACE_STONE = 2,
    SURFACE_TILE = 3,
    SURFACE_BRUSHED = 4,
};

static uint32_t add_material(TenonRenderMaterialLibrary* library, TenonRenderVec3 color,
                             float metallic, float roughness, uint32_t surface,
                             float surface_scale) {
    TenonRenderMaterialDesc desc = {0};
    desc.struct_size = sizeof(TenonRenderMaterialDesc);
    desc.base_color = color;
    desc.emissive = (TenonRenderVec3){0.0f, 0.0f, 0.0f};
    desc.metallic = metallic;
    desc.roughness = roughness;
    desc.ior = 1.5f;
    desc.surface = surface;
    desc.surface_scale = surface_scale;
    uint32_t index = UINT32_MAX;
    if (tenon_render_material_library_add(library, &desc, &index) != TENON_OK) {
        return UINT32_MAX;
    }
    return index;
}

static void yaw_rotation(TenonRenderQuaternion* out, float degrees) {
    const float half = degrees * 0.00872664626f;
    out->x = 0.0f;
    out->y = sinf(half);
    out->z = 0.0f;
    out->w = cosf(half);
}

static uint32_t add_instance(TenonRenderGeometryLibrary* library, uint32_t mesh,
                             TenonRenderVec3 position, TenonRenderVec3 scale,
                             uint32_t material, float yaw_degrees) {
    TenonRenderInstanceDesc desc = {0};
    desc.struct_size = sizeof(TenonRenderInstanceDesc);
    desc.transform.position = position;
    desc.transform.scale = scale;
    yaw_rotation(&desc.transform.rotation, yaw_degrees);
    desc.mesh_index = mesh;
    desc.visibility_mask = 1;
    desc.base_color = (TenonRenderVec3){1.0f, 1.0f, 1.0f};
    desc.material_index = material;
    uint32_t index = UINT32_MAX;
    if (tenon_render_geometry_library_add_instance(library, &desc, &index) !=
        TENON_OK) {
        return UINT32_MAX;
    }
    return index;
}

int surface_demo_world_create(SurfaceDemoWorld* world) {
    memset(world, 0, sizeof(*world));
    TenonRenderGeometryLibraryDesc geometry_desc = {
        sizeof(TenonRenderGeometryLibraryDesc), 8, 64};
    TenonRenderMaterialLibraryDesc material_desc = {
        sizeof(TenonRenderMaterialLibraryDesc), 8};
    world->geometry = tenon_render_geometry_library_create(&geometry_desc);
    world->materials = tenon_render_material_library_create(&material_desc);
    if (world->geometry == NULL || world->materials == NULL) {
        return 0;
    }

    uint32_t cube = 0, plane = 0;
    tenon_render_geometry_library_add_primitive(
        world->geometry, TENON_RENDER_PRIMITIVE_CUBE, 1.0f, &cube);
    tenon_render_geometry_library_add_primitive(
        world->geometry, TENON_RENDER_PRIMITIVE_PLANE, 64.0f, &plane);

    const TenonRenderVec3 back = {0.022f, 0.022f, 0.024f};
    const TenonRenderVec3 dark = {0.058f, 0.056f, 0.053f};
    const TenonRenderVec3 oak = {0.250f, 0.126f, 0.056f};
    const TenonRenderVec3 granite = {0.430f, 0.412f, 0.384f};
    const TenonRenderVec3 clay = {0.400f, 0.268f, 0.198f};
    const TenonRenderVec3 steel = {0.760f, 0.740f, 0.706f};

    const uint32_t m_back =
        add_material(world->materials, back, 0.0f, 0.78f, SURFACE_NONE, 1.0f);
    const uint32_t m_plinth =
        add_material(world->materials, dark, 0.0f, 0.58f, SURFACE_STONE, 0.40f);
    const uint32_t m_control =
        add_material(world->materials, oak, 0.0f, 0.38f, SURFACE_NONE, 1.0f);
    const uint32_t m_wood =
        add_material(world->materials, oak, 0.0f, 0.34f, SURFACE_WOOD, 0.20f);
    const uint32_t m_stone =
        add_material(world->materials, granite, 0.0f, 0.52f, SURFACE_STONE, 0.30f);
    const uint32_t m_tile =
        add_material(world->materials, clay, 0.0f, 0.42f, SURFACE_TILE, 0.36f);
    const uint32_t m_metal =
        add_material(world->materials, steel, 0.92f, 0.20f, SURFACE_BRUSHED, 0.16f);
    if (m_back == UINT32_MAX || m_plinth == UINT32_MAX || m_control == UINT32_MAX ||
        m_wood == UINT32_MAX || m_stone == UINT32_MAX || m_tile == UINT32_MAX ||
        m_metal == UINT32_MAX) {
        return 0;
    }

    /* backdrop keeps the cloudy sky out of frame and the plates readable */
    add_instance(world->geometry, cube, (TenonRenderVec3){0.0f, 1.70f, -1.55f},
                 (TenonRenderVec3){9.00f, 4.20f, 0.12f}, m_back, 0.0f);
    add_instance(world->geometry, cube, (TenonRenderVec3){0.0f, 0.13f, 0.0f},
                 (TenonRenderVec3){4.60f, 0.26f, 1.05f}, m_plinth, 0.0f);

    const float xs[5] = {-1.56f, -0.78f, 0.0f, 0.78f, 1.56f};
    const uint32_t mats[5] = {m_control, m_wood, m_stone, m_tile, m_metal};
    for (int i = 0; i < 5; ++i) {
        const float yaw = (i % 2 == 0 ? -11.0f : 9.0f);
        add_instance(world->geometry, cube, (TenonRenderVec3){xs[i], 0.775f, 0.04f},
                     (TenonRenderVec3){0.66f, 1.02f, 0.10f}, mats[i], yaw);
    }
    (void)plane;

    world->sky.struct_size = sizeof(TenonRenderSky);
    world->sky.mode = TENON_RENDER_SKY_GRADIENT;
    world->sky.zenith_color = (TenonRenderVec3){0.010f, 0.012f, 0.016f};
    world->sky.horizon_color = (TenonRenderVec3){0.052f, 0.058f, 0.070f};
    world->sky.ground_color = (TenonRenderVec3){0.004f, 0.004f, 0.005f};
    world->sky.sun_direction = (TenonRenderVec3){-0.62f, 0.42f, 0.66f};
    world->sky.sun_color = (TenonRenderVec3){1.00f, 0.88f, 0.70f};
    world->sky.sun_intensity = 2.0f;
    world->sky.sun_angular_radius_degrees = 0.60f;
    world->sky.horizon_exponent = 2.6f;

    world->lights[0].struct_size = sizeof(TenonRenderLight);
    world->lights[0].type = TENON_RENDER_LIGHT_DIRECTIONAL;
    world->lights[0].direction = (TenonRenderVec3){0.48f, -0.46f, -0.75f};
    world->lights[0].color = (TenonRenderVec3){1.00f, 0.86f, 0.68f};
    world->lights[0].intensity = 5.4f;
    world->lights[0].angular_radius_degrees = 0.60f;

    world->lights[1].struct_size = sizeof(TenonRenderLight);
    world->lights[1].type = TENON_RENDER_LIGHT_DIRECTIONAL;
    world->lights[1].direction = (TenonRenderVec3){-0.58f, -0.30f, 0.30f};
    world->lights[1].color = (TenonRenderVec3){0.36f, 0.55f, 0.92f};
    world->lights[1].intensity = 1.1f;
    world->lights[1].shadow_flags = TENON_RENDER_LIGHT_SHADOW_DISABLED;

    world->lights[2].struct_size = sizeof(TenonRenderLight);
    world->lights[2].type = TENON_RENDER_LIGHT_POINT;
    world->lights[2].position = (TenonRenderVec3){0.30f, 1.05f, -1.15f};
    world->lights[2].color = (TenonRenderVec3){1.00f, 0.74f, 0.46f};
    world->lights[2].intensity = 1.9f;
    world->lights[2].range = 2.6f;
    world->lights[2].shadow_flags = TENON_RENDER_LIGHT_SHADOW_DISABLED;

    world->camera.struct_size = sizeof(TenonRenderCameraDesc);
    world->camera.position = (TenonRenderVec3){0.62f, 1.10f, 3.92f};
    world->camera.target = (TenonRenderVec3){0.0f, 0.80f, 0.02f};
    world->camera.up = (TenonRenderVec3){0.0f, 1.0f, 0.0f};
    world->camera.vertical_fov_degrees = 31.0f;
    world->camera.near_distance = 0.02f;
    world->camera.far_distance = 80.0f;
    world->camera.projection = TENON_RENDER_PROJECTION_PERSPECTIVE;

    world->frame.struct_size = sizeof(TenonRenderFrameDesc);
    world->frame.geometry = world->geometry;
    world->frame.materials = world->materials;
    world->frame.camera = &world->camera;
    world->frame.lights = world->lights;
    world->frame.light_count = 3;
    world->frame.environment = (TenonRenderVec3){0.012f, 0.013f, 0.016f};
    world->frame.sky = &world->sky;
    world->frame.random_seed = 20261129;
    world->frame.exposure_ev = 0.55f;
    world->frame.max_path_depth = 10;
    world->frame.cluster_grid_x = 12;
    world->frame.cluster_grid_y = 7;
    world->frame.cluster_grid_z = 12;
    return 1;
}

void surface_demo_world_orbit(SurfaceDemoWorld* world, float degrees) {
    const float radius = sqrtf(world->camera.position.x * world->camera.position.x +
                               world->camera.position.z * world->camera.position.z);
    const float angle = atan2f(world->camera.position.z, world->camera.position.x) +
                        degrees * 0.017453292f;
    world->camera.position.x = cosf(angle) * radius;
    world->camera.position.z = sinf(angle) * radius;
}

void surface_demo_world_destroy(SurfaceDemoWorld* world) {
    tenon_render_material_library_destroy(world->materials);
    tenon_render_geometry_library_destroy(world->geometry);
    memset(world, 0, sizeof(*world));
}
