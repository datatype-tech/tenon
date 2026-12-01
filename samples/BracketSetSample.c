/* Bracket-set hero render.
 *
 * A dougong close-up, warm timber against dark plaster, lit by one low sun.
 * This is the image the README leads with: it should read as joinery, the way
 * the site does, and it has to be engine output rather than a photograph.
 */
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include <tenon/TenonEngine.h>

static TenonRenderQuaternion axis_angle(TenonRenderVec3 axis, float degrees)
{
    const float half = degrees * 0.00872664626f;
    const float len = sqrtf(axis.x * axis.x + axis.y * axis.y + axis.z * axis.z);
    const float s = sinf(half) / (len > 0.0f ? len : 1.0f);
    return (TenonRenderQuaternion){axis.x * s, axis.y * s, axis.z * s, cosf(half)};
}

static uint32_t material(TenonRenderMaterialLibrary* lib, TenonRenderVec3 color,
                         float roughness, uint32_t surface, float scale)
{
    TenonRenderMaterialDesc desc = {0};
    desc.struct_size = sizeof(TenonRenderMaterialDesc);
    desc.base_color = color;
    desc.emissive = (TenonRenderVec3){0.0f, 0.0f, 0.0f};
    desc.metallic = 0.0f;
    desc.roughness = roughness;
    desc.ior = 1.5f;
    desc.surface = surface;
    desc.surface_scale = scale;
    uint32_t index = UINT32_MAX;
    if (tenon_render_material_library_add(lib, &desc, &index) != TENON_OK) {
        return UINT32_MAX;
    }
    return index;
}

static uint32_t put(TenonRenderGeometryLibrary* lib, uint32_t mesh,
                    TenonRenderVec3 position, TenonRenderVec3 scale,
                    TenonRenderQuaternion rotation, uint32_t mat)
{
    TenonRenderInstanceDesc desc = {0};
    desc.struct_size = sizeof(TenonRenderInstanceDesc);
    desc.transform.position = position;
    desc.transform.scale = scale;
    desc.transform.rotation = rotation;
    desc.mesh_index = mesh;
    desc.visibility_mask = 1;
    desc.base_color = (TenonRenderVec3){1.0f, 1.0f, 1.0f};
    desc.material_index = mat;
    uint32_t index = UINT32_MAX;
    if (tenon_render_geometry_library_add_instance(lib, &desc, &index) != TENON_OK) {
        return UINT32_MAX;
    }
    return index;
}

int main(int argc, char** argv)
{
    const char* output = argc > 2 && strcmp(argv[1], "--output") == 0
                             ? argv[2]
                             : "bracket-set.png";
    uint32_t width = 1600;
    uint32_t height = 900;
    uint32_t spp = 28;
    for (int i = 3; i + 1 < argc; ++i) {
        if (strcmp(argv[i], "--width") == 0) {
            width = (uint32_t)strtoul(argv[i + 1], NULL, 10);
        } else if (strcmp(argv[i], "--height") == 0) {
            height = (uint32_t)strtoul(argv[i + 1], NULL, 10);
        } else if (strcmp(argv[i], "--spp") == 0) {
            spp = (uint32_t)strtoul(argv[i + 1], NULL, 10);
        }
    }

    TenonRenderGeometryLibraryDesc gdesc = {sizeof(TenonRenderGeometryLibraryDesc), 8, 256};
    TenonRenderMaterialLibraryDesc mdesc = {sizeof(TenonRenderMaterialLibraryDesc), 8};
    TenonRenderGeometryLibrary* geometry = tenon_render_geometry_library_create(&gdesc);
    TenonRenderMaterialLibrary* materials = tenon_render_material_library_create(&mdesc);
    if (geometry == NULL || materials == NULL) {
        fprintf(stderr, "scene: %s\n", tenon_last_error());
        return 1;
    }

    uint32_t cube = 0;
    tenon_render_geometry_library_add_primitive(
        geometry, TENON_RENDER_PRIMITIVE_CUBE, 1.0f, &cube);

    const uint32_t m_wood = material(materials, (TenonRenderVec3){0.330f, 0.172f, 0.082f},
                                     0.44f, 1, 0.34f);
    const uint32_t m_wood_dark = material(materials,
                                          (TenonRenderVec3){0.225f, 0.112f, 0.052f},
                                          0.52f, 1, 0.28f);
    const uint32_t m_plaster = material(materials,
                                        (TenonRenderVec3){0.075f, 0.064f, 0.052f}, 0.88f,
                                        2, 0.30f);
    if (m_wood == UINT32_MAX || m_wood_dark == UINT32_MAX || m_plaster == UINT32_MAX) {
        fprintf(stderr, "scene: %s\n", tenon_last_error());
        return 1;
    }

    /* plaster wall behind, and a low shaft holding the brackets up */
    put(geometry, cube, (TenonRenderVec3){0.0f, 1.2f, -1.65f},
        (TenonRenderVec3){9.0f, 4.4f, 0.10f}, (TenonRenderQuaternion){0, 0, 0, 1}, m_plaster);

    const TenonRenderQuaternion id = {0, 0, 0, 1};
    const float bays[3] = {-1.35f, 0.0f, 1.35f};
    for (int b = 0; b < 3; ++b) {
        const float x = bays[b];
        const uint32_t m = (b == 1) ? m_wood : m_wood_dark;
        /* shaft */
        put(geometry, cube, (TenonRenderVec3){x, 0.42f, -0.62f},
            (TenonRenderVec3){0.24f, 0.98f, 0.24f}, id, m);
        /* bearing block (ludou) */
        put(geometry, cube, (TenonRenderVec3){x, 0.995f, -0.62f},
            (TenonRenderVec3){0.40f, 0.16f, 0.40f}, id, m);
        /* first arm, along x */
        put(geometry, cube, (TenonRenderVec3){x, 1.09f, -0.62f},
            (TenonRenderVec3){1.06f, 0.12f, 0.22f}, id, m);
        /* capping block at both ends of that arm */
        for (int s = -1; s <= 1; s += 2) {
            put(geometry, cube, (TenonRenderVec3){x + 0.42f * (float)s, 1.20f, -0.62f},
                (TenonRenderVec3){0.20f, 0.11f, 0.24f}, id, m);
        }
        /* second arm, along z, shorter, sitting on the capping blocks */
        put(geometry, cube, (TenonRenderVec3){x, 1.30f, -0.62f},
            (TenonRenderVec3){0.20f, 0.11f, 0.92f}, id, m);
        /* the angled cantilever: a short arm lifting away from the wall */
        put(geometry, cube, (TenonRenderVec3){x, 1.31f, -0.20f},
            (TenonRenderVec3){0.16f, 0.10f, 0.62f},
            axis_angle((TenonRenderVec3){1.0f, 0.0f, 0.0f}, -7.0f), m);
        /* tapering nose blocks at the arm tips (visually the stepped profile) */
        for (int k = 0; k < 3; ++k) {
            const float t = (float)k;
            put(geometry, cube, (TenonRenderVec3){x, 1.30f - 0.075f * t, 0.14f + 0.10f * t},
                (TenonRenderVec3){0.20f - 0.03f * t, 0.10f, 0.10f},
                axis_angle((TenonRenderVec3){1.0f, 0.0f, 0.0f}, -7.0f), m);
        }
    }
    /* one heavy beam across the bays, above the brackets */
    put(geometry, cube, (TenonRenderVec3){0.0f, 1.55f, -0.62f},
        (TenonRenderVec3){4.2f, 0.30f, 0.34f}, id, m_wood_dark);

    TenonRenderSky sky = {0};
    sky.struct_size = sizeof(TenonRenderSky);
    sky.mode = TENON_RENDER_SKY_GRADIENT;
    sky.zenith_color = (TenonRenderVec3){0.020f, 0.016f, 0.013f};
    sky.horizon_color = (TenonRenderVec3){0.090f, 0.068f, 0.048f};
    sky.ground_color = (TenonRenderVec3){0.010f, 0.008f, 0.007f};
    sky.sun_direction = (TenonRenderVec3){-0.55f, -0.42f, 0.72f};
    sky.sun_color = (TenonRenderVec3){1.00f, 0.80f, 0.58f};
    sky.sun_intensity = 1.4f;
    sky.sun_angular_radius_degrees = 4.0f;
    sky.horizon_exponent = 2.0f;

    TenonRenderLight lights[2] = {0};
    lights[0].struct_size = sizeof(TenonRenderLight);
    lights[0].type = TENON_RENDER_LIGHT_DIRECTIONAL;
    lights[0].direction = (TenonRenderVec3){-0.62f, -0.50f, 0.60f};
    lights[0].color = (TenonRenderVec3){1.00f, 0.82f, 0.62f};
    lights[0].intensity = 9.0f;
    lights[0].angular_radius_degrees = 3.0f;

    lights[1].struct_size = sizeof(TenonRenderLight);
    lights[1].type = TENON_RENDER_LIGHT_DIRECTIONAL;
    lights[1].direction = (TenonRenderVec3){0.70f, -0.20f, -0.40f};
    lights[1].color = (TenonRenderVec3){0.28f, 0.30f, 0.36f};
    lights[1].intensity = 0.55f;
    lights[1].shadow_flags = TENON_RENDER_LIGHT_SHADOW_DISABLED;

    TenonRenderCameraDesc camera = {0};
    camera.struct_size = sizeof(TenonRenderCameraDesc);
    camera.position = (TenonRenderVec3){0.74f, 0.46f, 1.20f};
    camera.target = (TenonRenderVec3){-0.18f, 1.06f, -0.62f};
    camera.up = (TenonRenderVec3){0.0f, 1.0f, 0.0f};
    camera.vertical_fov_degrees = 52.0f;
    camera.near_distance = 0.02f;
    camera.far_distance = 60.0f;
    camera.projection = TENON_RENDER_PROJECTION_PERSPECTIVE;

    TenonRenderFrameDesc frame = {0};
    frame.struct_size = sizeof(TenonRenderFrameDesc);
    frame.geometry = geometry;
    frame.materials = materials;
    frame.camera = &camera;
    frame.lights = lights;
    frame.light_count = 2;
    frame.environment = (TenonRenderVec3){0.020f, 0.017f, 0.014f};
    frame.sky = &sky;
    frame.random_seed = 20261201;
    frame.exposure_ev = 1.05f;
    frame.max_path_depth = 8;
    frame.cluster_grid_x = 12;
    frame.cluster_grid_y = 7;
    frame.cluster_grid_z = 12;

    TenonRenderOfflineDesc odesc = {0};
    odesc.struct_size = sizeof(TenonRenderOfflineDesc);
    odesc.path = TENON_RENDER_PATH_VULKAN_RAY_TRACING;
    odesc.enable_denoising = 1;
    TenonRenderOffline* offline = tenon_render_offline_create(&odesc);
    if (offline == NULL) {
        fprintf(stderr, "offline: %s\n", tenon_last_error());
        return 1;
    }

    TenonRenderImageDesc idesc = {0};
    idesc.struct_size = sizeof(TenonRenderImageDesc);
    idesc.extent = (TenonRenderExtent){width * 2, height * 2};
    idesc.output_extent = (TenonRenderExtent){width, height};
    idesc.format = TENON_RENDER_IMAGE_RGBA8_UNORM;
    idesc.samples_per_pixel = spp;
    TenonRenderImage* image = tenon_render_image_create(&idesc);
    if (image == NULL || tenon_render_offline_render(offline, &frame, image) != TENON_OK) {
        fprintf(stderr, "render: %s\n", tenon_last_error());
        return 1;
    }
    TenonRenderImageExportDesc edesc = {0};
    edesc.struct_size = sizeof(TenonRenderImageExportDesc);
    edesc.path = output;
    edesc.compression_level = 7;
    edesc.overwrite = 1;
    edesc.tone_mapper = TENON_RENDER_TONE_MAPPER_PBR_NEUTRAL;
    if (tenon_render_image_export(image, &edesc) != TENON_OK) {
        fprintf(stderr, "export: %s\n", tenon_last_error());
        return 1;
    }
    printf("wrote %s\n", output);
    tenon_render_image_destroy(image);
    tenon_render_offline_destroy(offline);
    tenon_render_material_library_destroy(materials);
    tenon_render_geometry_library_destroy(geometry);
    return 0;
}
