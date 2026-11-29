#include "JoineryDemoWorld.h"

#include <math.h>
#include <string.h>

static TenonRenderQuaternion axis_angle(TenonRenderVec3 axis, float degrees)
{
    const float half = degrees * 0.00872664626f;
    const float length = sqrtf(axis.x * axis.x + axis.y * axis.y + axis.z * axis.z);
    const float s = sinf(half) / (length > 0.0f ? length : 1.0f);
    return (TenonRenderQuaternion){axis.x * s, axis.y * s, axis.z * s, cosf(half)};
}

static uint32_t material(JoineryDemoWorld* world, TenonRenderVec3 color,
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
    if (tenon_render_material_library_add(world->materials, &desc, &index) != TENON_OK) {
        return UINT32_MAX;
    }
    return index;
}

static uint32_t put(JoineryDemoWorld* world, uint32_t mesh, TenonRenderVec3 position,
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

static const TenonRenderVec3 k_wood = {0.078f, 0.041f, 0.020f};
static const TenonRenderVec3 k_stone = {0.27f, 0.24f, 0.20f};
static const TenonRenderVec3 k_bronze = {0.64f, 0.37f, 0.16f};
static const TenonRenderVec3 k_chrome = {0.96f, 0.94f, 0.90f};

/* one upright with two arms crossing it, seated on the plinth */
static int build_joint(JoineryDemoWorld* world, uint32_t cube, uint32_t sphere,
                       uint32_t m_wood, uint32_t m_ember, TenonRenderVec3 origin,
                       float turn)
{
    const TenonRenderQuaternion upright = {0, 0, 0, 1};
    const TenonRenderVec3 up = {0, 1, 0};
    return put(world, cube, (TenonRenderVec3){origin.x, origin.y + 1.12f, origin.z},
               (TenonRenderVec3){0.42f, 2.24f, 0.42f}, upright, m_wood, k_wood) !=
               UINT32_MAX &&
           put(world, cube, (TenonRenderVec3){origin.x, origin.y + 1.42f, origin.z},
               (TenonRenderVec3){3.10f, 0.28f, 0.28f}, axis_angle(up, turn), m_wood,
               k_wood) != UINT32_MAX &&
           put(world, cube, (TenonRenderVec3){origin.x, origin.y + 0.94f, origin.z},
               (TenonRenderVec3){0.28f, 0.28f, 3.10f}, axis_angle(up, turn), m_wood,
               k_wood) != UINT32_MAX &&
           put(world, cube, (TenonRenderVec3){origin.x, origin.y + 2.06f, origin.z},
               (TenonRenderVec3){0.66f, 0.20f, 0.20f}, axis_angle(up, turn), m_wood,
               (TenonRenderVec3){0.10f, 0.055f, 0.026f}) != UINT32_MAX &&
           put(world, sphere,
               (TenonRenderVec3){origin.x + 0.42f, origin.y + 1.18f, origin.z + 0.42f},
               (TenonRenderVec3){0.16f, 0.16f, 0.16f}, upright, m_ember,
               (TenonRenderVec3){0.30f, 0.12f, 0.04f}) != UINT32_MAX;
}

int joinery_demo_world_create(JoineryDemoWorld* world)
{
    memset(world, 0, sizeof(*world));
    TenonRenderGeometryLibraryDesc geometry_desc = {
        sizeof(TenonRenderGeometryLibraryDesc), 4, 96};
    TenonRenderMaterialLibraryDesc material_desc = {
        sizeof(TenonRenderMaterialLibraryDesc), 10};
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
    const TenonRenderVec3 sand = {0.27f, 0.23f, 0.18f};
    const TenonRenderVec3 plaster = {0.24f, 0.23f, 0.21f};
    const uint32_t m_sand = material(world, sand, none, 0.0f, 0.80f, 0.0f);
    const uint32_t m_stone = material(world, k_stone, none, 0.0f, 0.44f, 0.0f);
    const uint32_t m_plaster = material(world, plaster, none, 0.0f, 0.90f, 0.0f);
    const uint32_t m_wood = material(world, k_wood, none, 0.0f, 0.38f, 0.0f);
    const uint32_t m_bronze = material(world, k_bronze, none, 0.90f, 0.24f, 0.0f);
    const uint32_t m_chrome = material(world, k_chrome, none, 1.0f, 0.06f, 0.0f);
    const uint32_t m_ember = material(world, (TenonRenderVec3){0.28f, 0.11f, 0.035f},
                                      (TenonRenderVec3){2.10f, 0.72f, 0.22f}, 0.0f,
                                      0.50f, 0.0f);
    if (m_sand == UINT32_MAX || m_stone == UINT32_MAX || m_plaster == UINT32_MAX ||
        m_wood == UINT32_MAX || m_bronze == UINT32_MAX || m_chrome == UINT32_MAX ||
        m_ember == UINT32_MAX) {
        return 0;
    }

    const TenonRenderQuaternion upright = {0, 0, 0, 1};
    const TenonRenderVec3 up = {0, 1, 0};

    /* ground, plinth, upper slab */
    put(world, plane, (TenonRenderVec3){0, 0, 0}, (TenonRenderVec3){1, 1, 1}, upright,
        m_sand, sand);
    put(world, cube, (TenonRenderVec3){0, 0.14f, 0}, (TenonRenderVec3){8.20f, 0.28f, 8.20f},
        upright, m_stone, k_stone);
    put(world, cube, (TenonRenderVec3){0, 0.36f, 0}, (TenonRenderVec3){5.60f, 0.16f, 5.60f},
        upright, m_stone, (TenonRenderVec3){0.40f, 0.35f, 0.28f});

    /* the hero joint, standing on the slab, arms turned ten degrees off the axis */
    if (!build_joint(world, cube, sphere, m_wood, m_ember,
                     (TenonRenderVec3){0, 0.44f, 0}, 10.0f)) {
        return 0;
    }

    /* four uprights behind and beside it, bronze collar and ring on each */
    const float pillar_x[4] = {-3.30f, 3.30f, -3.95f, 3.95f};
    const float pillar_z[4] = {-3.30f, -3.30f, 1.05f, 1.05f};
    const float pillar_h[4] = {2.30f, 2.05f, 1.55f, 1.80f};
    for (int i = 0; i < 4; ++i) {
        const uint32_t body = (i % 2 == 0) ? m_stone : m_plaster;
        put(world, cube,
            (TenonRenderVec3){pillar_x[i], 0.44f + pillar_h[i] * 0.5f, pillar_z[i]},
            (TenonRenderVec3){0.34f, pillar_h[i], 0.34f}, upright, body, k_stone);
        put(world, cube,
            (TenonRenderVec3){pillar_x[i], 0.44f + pillar_h[i] + 0.05f, pillar_z[i]},
            (TenonRenderVec3){0.44f, 0.10f, 0.44f}, upright, m_bronze, k_bronze);
        put(world, torus,
            (TenonRenderVec3){pillar_x[i], 0.44f + pillar_h[i] + 0.27f, pillar_z[i]},
            (TenonRenderVec3){0.23f, 0.23f, 0.23f}, axis_angle(up, 90.0f), m_bronze,
            k_bronze);
    }

    /* chrome sphere on a low block, rear right */
    put(world, cube, (TenonRenderVec3){2.10f, 0.72f, -2.35f},
        (TenonRenderVec3){0.58f, 0.56f, 0.58f}, upright, m_stone, k_stone);
    put(world, sphere, (TenonRenderVec3){2.10f, 1.42f, -2.35f},
        (TenonRenderVec3){0.40f, 0.40f, 0.40f}, upright, m_chrome, k_chrome);

    /* bronze ring standing on edge, rear left */
    put(world, torus, (TenonRenderVec3){-2.55f, 1.02f, 1.35f},
        (TenonRenderVec3){0.80f, 0.80f, 0.80f},
        axis_angle((TenonRenderVec3){0, 0, 1}, 90.0f), m_bronze, k_bronze);

    /* a screen of thin slats far behind: rhythm, and the sky still shows through */
    for (int i = 0; i < 7; ++i) {
        const float x = -4.50f + 1.50f * (float)i;
        put(world, cube, (TenonRenderVec3){x, 1.95f, -7.0f},
            (TenonRenderVec3){0.18f, 3.30f, 0.18f}, upright, m_plaster,
            (TenonRenderVec3){0.40f, 0.35f, 0.28f});
    }

    world->camera.struct_size = sizeof(TenonRenderCameraDesc);
    world->camera.position = (TenonRenderVec3){3.95f, 1.80f, 6.55f};
    world->camera.target = (TenonRenderVec3){0.00f, 1.32f, -0.55f};
    world->camera.up = (TenonRenderVec3){0, 1, 0};
    world->camera.vertical_fov_degrees = 30.0f;
    world->camera.near_distance = 0.05f;
    world->camera.far_distance = 160.0f;
    world->camera.projection = TENON_RENDER_PROJECTION_PERSPECTIVE;

    world->sky.struct_size = sizeof(TenonRenderSky);
    world->sky.mode = TENON_RENDER_SKY_GRADIENT;
    world->sky.zenith_color = (TenonRenderVec3){0.040f, 0.090f, 0.250f};
    world->sky.horizon_color = (TenonRenderVec3){0.50f, 0.56f, 0.68f};
    world->sky.ground_color = (TenonRenderVec3){0.10f, 0.085f, 0.070f};
    world->sky.sun_direction = (TenonRenderVec3){-0.46f, 0.32f, 0.60f};
    world->sky.sun_color = (TenonRenderVec3){1.00f, 0.74f, 0.46f};
    world->sky.sun_intensity = 7.2f;
    world->sky.sun_angular_radius_degrees = 1.10f;
    world->sky.horizon_exponent = 2.0f;

    world->lights[0].struct_size = sizeof(TenonRenderLight);
    world->lights[0].type = TENON_RENDER_LIGHT_DIRECTIONAL;
    world->lights[0].direction = (TenonRenderVec3){0.46f, -0.32f, -0.60f};
    world->lights[0].color = (TenonRenderVec3){1.00f, 0.76f, 0.50f};
    world->lights[0].intensity = 6.0f;
    world->lights[0].angular_radius_degrees = 1.10f;

    world->lights[1].struct_size = sizeof(TenonRenderLight);
    world->lights[1].type = TENON_RENDER_LIGHT_DIRECTIONAL;
    world->lights[1].direction = (TenonRenderVec3){0.15f, -0.55f, 0.82f};
    world->lights[1].color = (TenonRenderVec3){0.46f, 0.62f, 1.00f};
    world->lights[1].intensity = 0.55f;
    world->lights[1].shadow_flags = TENON_RENDER_LIGHT_SHADOW_DISABLED;

    world->lights[2].struct_size = sizeof(TenonRenderLight);
    world->lights[2].type = TENON_RENDER_LIGHT_POINT;
    world->lights[2].position = (TenonRenderVec3){0, 2.10f, 1.30f};
    world->lights[2].color = (TenonRenderVec3){1.00f, 0.68f, 0.38f};
    world->lights[2].intensity = 2.6f;
    world->lights[2].range = 6.0f;
    world->lights[2].shadow_flags = TENON_RENDER_LIGHT_SHADOW_DISABLED;

    world->frame.struct_size = sizeof(TenonRenderFrameDesc);
    world->frame.geometry = world->geometry;
    world->frame.materials = world->materials;
    world->frame.camera = &world->camera;
    world->frame.lights = world->lights;
    world->frame.light_count = 3;
    world->frame.environment = (TenonRenderVec3){0.045f, 0.050f, 0.070f};
    world->frame.sky = &world->sky;
    world->frame.random_seed = 20261129;
    world->frame.exposure_ev = -0.05f;
    world->frame.max_path_depth = 8;
    world->frame.cluster_grid_x = 16;
    world->frame.cluster_grid_y = 9;
    world->frame.cluster_grid_z = 24;
    return 1;
}

void joinery_demo_world_destroy(JoineryDemoWorld* world)
{
    tenon_render_material_library_destroy(world->materials);
    tenon_render_geometry_library_destroy(world->geometry);
    memset(world, 0, sizeof(*world));
}
