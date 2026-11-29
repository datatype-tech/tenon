/* Surface demo: four plates, four procedural surfaces.
 *
 * The renderer has no texture sampling yet, so materials carry a pattern id
 * (`surface`) plus a world-space repeat (`surface_scale`). This scene lines
 * those up side by side: wood grain, stone speckle, floor tile, brushed metal,
 * with an unpatterned control plate on the left.
 */
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include <tenon/TenonEngine.h>

typedef struct Options {
    const char* output;
    uint32_t width;
    uint32_t height;
    uint32_t samples;
    uint32_t ssaa;
    uint32_t frames;
    float orbit;
    int denoise;
} Options;

enum Surface {
    SURFACE_NONE = 0,
    SURFACE_WOOD = 1,
    SURFACE_STONE = 2,
    SURFACE_TILE = 3,
    SURFACE_BRUSHED = 4,
};

static Options parse_options(int argc, char** argv)
{
    Options options = {"surface.png", 1280, 720, 24, 2, 1, 0.0f, 1};
    for (int i = 1; i < argc; ++i) {
        if (strcmp(argv[i], "--no-denoise") == 0) {
            options.denoise = 0;
            continue;
        }
        if (i + 1 >= argc) {
            break;
        }
        if (strcmp(argv[i], "--output") == 0) {
            options.output = argv[i + 1];
        } else if (strcmp(argv[i], "--width") == 0) {
            options.width = (uint32_t)strtoul(argv[i + 1], NULL, 10);
        } else if (strcmp(argv[i], "--height") == 0) {
            options.height = (uint32_t)strtoul(argv[i + 1], NULL, 10);
        } else if (strcmp(argv[i], "--spp") == 0) {
            options.samples = (uint32_t)strtoul(argv[i + 1], NULL, 10);
        } else if (strcmp(argv[i], "--ssaa") == 0) {
            options.ssaa = (uint32_t)strtoul(argv[i + 1], NULL, 10);
        } else if (strcmp(argv[i], "--frames") == 0) {
            options.frames = (uint32_t)strtoul(argv[i + 1], NULL, 10);
        } else if (strcmp(argv[i], "--orbit") == 0) {
            options.orbit = (float)strtod(argv[i + 1], NULL);
        }
    }
    return options;
}

static uint32_t add_material(TenonRenderMaterialLibrary* library, TenonRenderVec3 color,
                             float metallic, float roughness, uint32_t surface,
                             float surface_scale)
{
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

static void yaw_rotation(TenonRenderQuaternion* out, float degrees)
{
    const float half = degrees * 0.00872664626f;
    out->x = 0.0f;
    out->y = sinf(half);
    out->z = 0.0f;
    out->w = cosf(half);
}

static uint32_t add_instance(TenonRenderGeometryLibrary* library, uint32_t mesh,
                             TenonRenderVec3 position, TenonRenderVec3 scale,
                             uint32_t material, float yaw_degrees)
{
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
    if (tenon_render_geometry_library_add_instance(library, &desc, &index) != TENON_OK) {
        return UINT32_MAX;
    }
    return index;
}

static int render_frame(TenonRenderOffline* offline, TenonRenderFrameDesc* frame,
                        const Options* options, const char* path)
{
    TenonRenderImageDesc image_desc = {0};
    image_desc.struct_size = sizeof(TenonRenderImageDesc);
    image_desc.extent = (TenonRenderExtent){options->width * options->ssaa,
                                            options->height * options->ssaa};
    image_desc.output_extent = (TenonRenderExtent){options->width, options->height};
    image_desc.format = TENON_RENDER_IMAGE_RGBA8_UNORM;
    image_desc.samples_per_pixel = options->samples;
    TenonRenderImage* image = tenon_render_image_create(&image_desc);
    if (image == NULL) {
        fprintf(stderr, "image: %s\n", tenon_last_error());
        return 0;
    }
    if (tenon_render_offline_render(offline, frame, image) != TENON_OK) {
        fprintf(stderr, "render: %s\n", tenon_last_error());
        tenon_render_image_destroy(image);
        return 0;
    }
    TenonRenderImageExportDesc export_desc = {0};
    export_desc.struct_size = sizeof(TenonRenderImageExportDesc);
    export_desc.path = path;
    export_desc.compression_level = 7;
    export_desc.overwrite = 1;
    export_desc.tone_mapper = TENON_RENDER_TONE_MAPPER_PBR_NEUTRAL;
    const int ok = tenon_render_image_export(image, &export_desc) == TENON_OK;
    if (!ok) {
        fprintf(stderr, "export: %s\n", tenon_last_error());
    }
    tenon_render_image_destroy(image);
    return ok;
}

int main(int argc, char** argv)
{
    const Options options = parse_options(argc, argv);
    if (options.width < 16 || options.height < 16 || options.samples == 0 ||
        options.samples > 4096 || options.ssaa == 0 || options.ssaa > 4 ||
        options.frames == 0 || options.frames > 240) {
        fprintf(stderr, "invalid size, samples, SSAA or frame count\n");
        return 1;
    }

    TenonRenderGeometryLibraryDesc geometry_desc = {
        sizeof(TenonRenderGeometryLibraryDesc), 8, 64};
    TenonRenderMaterialLibraryDesc material_desc = {
        sizeof(TenonRenderMaterialLibraryDesc), 8};
    TenonRenderGeometryLibrary* geometry =
        tenon_render_geometry_library_create(&geometry_desc);
    TenonRenderMaterialLibrary* materials =
        tenon_render_material_library_create(&material_desc);
    if (geometry == NULL || materials == NULL) {
        fprintf(stderr, "scene: %s\n", tenon_last_error());
        return 1;
    }

    uint32_t cube = 0, plane = 0;
    tenon_render_geometry_library_add_primitive(
        geometry, TENON_RENDER_PRIMITIVE_CUBE, 1.0f, &cube);
    tenon_render_geometry_library_add_primitive(
        geometry, TENON_RENDER_PRIMITIVE_PLANE, 64.0f, &plane);

    const TenonRenderVec3 back = {0.022f, 0.022f, 0.024f};
    const TenonRenderVec3 dark = {0.058f, 0.056f, 0.053f};
    const TenonRenderVec3 oak = {0.250f, 0.126f, 0.056f};
    const TenonRenderVec3 granite = {0.430f, 0.412f, 0.384f};
    const TenonRenderVec3 clay = {0.400f, 0.268f, 0.198f};
    const TenonRenderVec3 steel = {0.760f, 0.740f, 0.706f};

    const uint32_t m_back = add_material(materials, back, 0.0f, 0.78f, SURFACE_NONE, 1.0f);
    const uint32_t m_plinth = add_material(materials, dark, 0.0f, 0.58f, SURFACE_STONE, 0.40f);
    const uint32_t m_control = add_material(materials, oak, 0.0f, 0.38f, SURFACE_NONE, 1.0f);
    const uint32_t m_wood = add_material(materials, oak, 0.0f, 0.34f, SURFACE_WOOD, 0.20f);
    const uint32_t m_stone = add_material(materials, granite, 0.0f, 0.52f, SURFACE_STONE, 0.30f);
    const uint32_t m_tile = add_material(materials, clay, 0.0f, 0.42f, SURFACE_TILE, 0.36f);
    const uint32_t m_metal = add_material(materials, steel, 0.92f, 0.20f, SURFACE_BRUSHED, 0.16f);
    if (m_back == UINT32_MAX || m_plinth == UINT32_MAX || m_control == UINT32_MAX || m_wood == UINT32_MAX ||
        m_stone == UINT32_MAX || m_tile == UINT32_MAX || m_metal == UINT32_MAX) {
        fprintf(stderr, "scene: %s\n", tenon_last_error());
        return 1;
    }

    /* backdrop keeps the cloudy sky out of frame and the plates readable */
    add_instance(geometry, cube, (TenonRenderVec3){0.0f, 1.70f, -1.55f},
                 (TenonRenderVec3){9.00f, 4.20f, 0.12f}, m_back, 0.0f);
    add_instance(geometry, cube, (TenonRenderVec3){0.0f, 0.13f, 0.0f},
                 (TenonRenderVec3){4.60f, 0.26f, 1.05f}, m_plinth, 0.0f);

    const float xs[5] = {-1.56f, -0.78f, 0.0f, 0.78f, 1.56f};
    const uint32_t mats[5] = {m_control, m_wood, m_stone, m_tile, m_metal};
    for (int i = 0; i < 5; ++i) {
        const float yaw = (i % 2 == 0 ? -11.0f : 9.0f);
        add_instance(geometry, cube, (TenonRenderVec3){xs[i], 0.775f, 0.04f},
                     (TenonRenderVec3){0.66f, 1.02f, 0.10f}, mats[i], yaw);
    }
    (void)plane;

    TenonRenderSky sky = {0};
    sky.struct_size = sizeof(TenonRenderSky);
    sky.mode = TENON_RENDER_SKY_GRADIENT;
    sky.zenith_color = (TenonRenderVec3){0.010f, 0.012f, 0.016f};
    sky.horizon_color = (TenonRenderVec3){0.052f, 0.058f, 0.070f};
    sky.ground_color = (TenonRenderVec3){0.004f, 0.004f, 0.005f};
    sky.sun_direction = (TenonRenderVec3){-0.62f, 0.42f, 0.66f};
    sky.sun_color = (TenonRenderVec3){1.00f, 0.88f, 0.70f};
    sky.sun_intensity = 2.0f;
    sky.sun_angular_radius_degrees = 0.60f;
    sky.horizon_exponent = 2.6f;

    TenonRenderLight lights[3] = {0};
    lights[0].struct_size = sizeof(TenonRenderLight);
    lights[0].type = TENON_RENDER_LIGHT_DIRECTIONAL;
    lights[0].direction = (TenonRenderVec3){0.48f, -0.46f, -0.75f};
    lights[0].color = (TenonRenderVec3){1.00f, 0.86f, 0.68f};
    lights[0].intensity = 5.4f;
    lights[0].angular_radius_degrees = 0.60f;

    lights[1].struct_size = sizeof(TenonRenderLight);
    lights[1].type = TENON_RENDER_LIGHT_DIRECTIONAL;
    lights[1].direction = (TenonRenderVec3){-0.58f, -0.30f, 0.30f};
    lights[1].color = (TenonRenderVec3){0.36f, 0.55f, 0.92f};
    lights[1].intensity = 1.1f;
    lights[1].shadow_flags = TENON_RENDER_LIGHT_SHADOW_DISABLED;

    lights[2].struct_size = sizeof(TenonRenderLight);
    lights[2].type = TENON_RENDER_LIGHT_POINT;
    lights[2].position = (TenonRenderVec3){0.30f, 1.05f, -1.15f};
    lights[2].color = (TenonRenderVec3){1.00f, 0.74f, 0.46f};
    lights[2].intensity = 1.9f;
    lights[2].range = 2.6f;
    lights[2].shadow_flags = TENON_RENDER_LIGHT_SHADOW_DISABLED;

    TenonRenderCameraDesc camera = {0};
    camera.struct_size = sizeof(TenonRenderCameraDesc);
    camera.position = (TenonRenderVec3){0.62f, 1.10f, 3.92f};
    camera.target = (TenonRenderVec3){0.0f, 0.80f, 0.02f};
    camera.up = (TenonRenderVec3){0.0f, 1.0f, 0.0f};
    camera.vertical_fov_degrees = 31.0f;
    camera.near_distance = 0.02f;
    camera.far_distance = 80.0f;
    camera.projection = TENON_RENDER_PROJECTION_PERSPECTIVE;

    TenonRenderFrameDesc frame = {0};
    frame.struct_size = sizeof(TenonRenderFrameDesc);
    frame.geometry = geometry;
    frame.materials = materials;
    frame.camera = &camera;
    frame.lights = lights;
    frame.light_count = 3;
    frame.environment = (TenonRenderVec3){0.012f, 0.013f, 0.016f};
    frame.sky = &sky;
    frame.random_seed = 20261129;
    frame.exposure_ev = 0.55f;
    frame.max_path_depth = 10;
    frame.cluster_grid_x = 12;
    frame.cluster_grid_y = 7;
    frame.cluster_grid_z = 12;

    TenonRenderOfflineDesc offline_desc = {0};
    offline_desc.struct_size = sizeof(TenonRenderOfflineDesc);
    offline_desc.path = TENON_RENDER_PATH_VULKAN_RAY_TRACING;
    offline_desc.enable_denoising = options.denoise;
    TenonRenderOffline* offline = tenon_render_offline_create(&offline_desc);
    if (offline == NULL) {
        fprintf(stderr, "offline: %s\n", tenon_last_error());
        return 1;
    }

    char path[512];
    for (uint32_t i = 0; i < options.frames; ++i) {
        if (options.frames == 1) {
            snprintf(path, sizeof(path), "%s", options.output);
        } else {
            char stem[448];
            snprintf(stem, sizeof(stem), "%s", options.output);
            char* dot = strrchr(stem, '.');
            if (dot != NULL) {
                *dot = '\0';
            }
            snprintf(path, sizeof(path), "%s_%u.png", stem, i);
        }
        if (!render_frame(offline, &frame, &options, path)) {
            tenon_render_offline_destroy(offline);
            return 1;
        }
        printf("wrote %s\n", path);
        const float radius = sqrtf(camera.position.x * camera.position.x +
                                   camera.position.z * camera.position.z);
        const float angle = atan2f(camera.position.z, camera.position.x) +
                            options.orbit * 0.017453292f;
        camera.position.x = cosf(angle) * radius;
        camera.position.z = sinf(angle) * radius;
    }

    tenon_render_offline_destroy(offline);
    tenon_render_material_library_destroy(materials);
    tenon_render_geometry_library_destroy(geometry);
    return 0;
}
