#include <tenon/TenonEngine.h>

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef struct Options {
    const char* output;
    uint32_t width;
    uint32_t height;
    uint32_t samples;
    const char* path;
    int denoise;
    uint32_t ssaa;
} Options;

static Options parse_options(int argc, char** argv)
{
    Options options = {"tenon_offline_showcase.png", 800, 450, 32, "cpu",
                       1, 2};
    for (int i = 1; i + 1 < argc; ++i) {
        if (strcmp(argv[i], "--output") == 0) {
            options.output = argv[i + 1];
        } else if (strcmp(argv[i], "--width") == 0) {
            options.width = (uint32_t)strtoul(argv[i + 1], NULL, 10);
        } else if (strcmp(argv[i], "--height") == 0) {
            options.height = (uint32_t)strtoul(argv[i + 1], NULL, 10);
        } else if (strcmp(argv[i], "--spp") == 0) {
            options.samples = (uint32_t)strtoul(argv[i + 1], NULL, 10);
        } else if (strcmp(argv[i], "--path") == 0) {
            options.path = argv[i + 1];
        } else if (strcmp(argv[i], "--no-denoise") == 0) {
            options.denoise = 0;
        } else if (strcmp(argv[i], "--ssaa") == 0) {
            options.ssaa = (uint32_t)strtoul(argv[i + 1], NULL, 10);
        }
    }
    return options;
}

static TenonRenderTransform transform(float x, float y, float z, float scale)
{
    TenonRenderTransform value = {0};
    value.position = (TenonRenderVec3){x, y, z};
    value.rotation.w = 1.0f;
    value.scale = (TenonRenderVec3){scale, scale, scale};
    return value;
}

static uint32_t add_material(TenonRenderMaterialLibrary* library,
                             TenonRenderVec3 color, TenonRenderVec3 emissive,
                             float metallic, float roughness, float ior,
                             float transmission)
{
    TenonRenderMaterialDesc desc = {0};
    desc.struct_size = sizeof(TenonRenderMaterialDesc);
    desc.base_color = color;
    desc.emissive = emissive;
    desc.metallic = metallic;
    desc.roughness = roughness;
    desc.ior = ior;
    desc.transmission = transmission;
    uint32_t index = UINT32_MAX;
    if (tenon_render_material_library_add(library, &desc, &index) != TENON_OK) {
        fprintf(stderr, "material: %s\n", tenon_last_error());
    }
    return index;
}

static void add_instance(TenonRenderGeometryLibrary* geometry,
                         uint32_t mesh, TenonRenderTransform placement,
                         uint32_t material, TenonRenderVec3 base_color)
{
    TenonRenderInstanceDesc instance = {0};
    instance.struct_size = sizeof(TenonRenderInstanceDesc);
    instance.transform = placement;
    instance.mesh_index = mesh;
    instance.visibility_mask = 1;
    instance.base_color = base_color;
    instance.material_index = material;
    uint32_t index = 0;
    if (tenon_render_geometry_library_add_instance(geometry, &instance,
                                                   &index) != TENON_OK) {
        fprintf(stderr, "instance: %s\n", tenon_last_error());
    }
}

int main(int argc, char** argv)
{
    const Options options = parse_options(argc, argv);
    if (options.width < 16 || options.height < 16 || options.samples == 0 ||
        options.samples > 4096 || options.ssaa == 0 || options.ssaa > 4) {
        fprintf(stderr, "invalid width, height or sample count\n");
        return 1;
    }

    TenonRenderGeometryLibraryDesc library_desc = {
        sizeof(TenonRenderGeometryLibraryDesc), 8, 16};
    TenonRenderGeometryLibrary* geometry =
        tenon_render_geometry_library_create(&library_desc);
    TenonRenderMaterialLibraryDesc material_desc = {
        sizeof(TenonRenderMaterialLibraryDesc), 8};
    TenonRenderMaterialLibrary* materials =
        tenon_render_material_library_create(&material_desc);
    if (geometry == NULL || materials == NULL) {
        fprintf(stderr, "create: %s\n", tenon_last_error());
        tenon_render_geometry_library_destroy(geometry);
        tenon_render_material_library_destroy(materials);
        return 1;
    }

    uint32_t plane = 0;
    uint32_t sphere = 0;
    uint32_t torus = 0;
    uint32_t cube = 0;
    tenon_render_geometry_library_add_primitive(
        geometry, TENON_RENDER_PRIMITIVE_PLANE, 24.0f, &plane);
    tenon_render_geometry_library_add_primitive(
        geometry, TENON_RENDER_PRIMITIVE_SPHERE, 2.0f, &sphere);
    tenon_render_geometry_library_add_primitive(
        geometry, TENON_RENDER_PRIMITIVE_TORUS, 2.4f, &torus);
    tenon_render_geometry_library_add_primitive(
        geometry, TENON_RENDER_PRIMITIVE_CUBE, 1.0f, &cube);

    const uint32_t ground =
        add_material(materials, (TenonRenderVec3){0.18f, 0.19f, 0.2f},
                     (TenonRenderVec3){0, 0, 0}, 0.0f, 0.55f, 1.5f, 0.0f);
    const uint32_t red =
        add_material(materials, (TenonRenderVec3){0.75f, 0.12f, 0.06f},
                     (TenonRenderVec3){0, 0, 0}, 0.0f, 0.3f, 1.5f, 0.0f);
    const uint32_t green =
        add_material(materials, (TenonRenderVec3){0.08f, 0.62f, 0.2f},
                     (TenonRenderVec3){0, 0, 0}, 0.05f, 0.18f, 1.5f, 0.0f);
    const uint32_t gold =
        add_material(materials, (TenonRenderVec3){0.95f, 0.62f, 0.18f},
                     (TenonRenderVec3){0, 0, 0}, 1.0f, 0.16f, 1.5f, 0.0f);
    const uint32_t glass =
        add_material(materials, (TenonRenderVec3){0.55f, 0.75f, 0.86f},
                     (TenonRenderVec3){0, 0, 0}, 0.15f, 0.2f, 1.5f, 0.0f);
    const uint32_t emissive =
        add_material(materials, (TenonRenderVec3){0.1f, 0.1f, 0.1f},
                     (TenonRenderVec3){4.0f, 0.8f, 0.25f}, 0.0f, 0.4f, 1.5f,
                     0.0f);

    const int gpu = strcmp(options.path, "vulkan") == 0;
    add_instance(geometry, plane, transform(0.0f, -1.0f, 0.0f, 1.0f),
                 ground,
                 (TenonRenderVec3){0.18f, 0.19f, 0.2f});
    add_instance(geometry, sphere, transform(-1.7f, 0.0f, 0.2f, 1.0f),
                 red,
                 (TenonRenderVec3){0.75f, 0.12f, 0.06f});
    add_instance(geometry, sphere, transform(1.4f, 0.05f, -0.1f, 0.9f),
                 green,
                 (TenonRenderVec3){0.08f, 0.62f, 0.2f});
    add_instance(geometry, sphere, transform(0.1f, 0.25f, -1.7f, 0.72f),
                 gold,
                 (TenonRenderVec3){0.95f, 0.62f, 0.18f});
    add_instance(geometry, cube, transform(2.6f, -0.5f, 1.4f, 0.8f),
                 glass,
                 (TenonRenderVec3){0.75f, 0.88f, 0.9f});
    add_instance(geometry, cube, transform(-2.7f, -0.65f, 1.2f, 0.6f),
                 emissive,
                 (TenonRenderVec3){0.8f, 0.3f, 0.1f});

    TenonRenderCameraDesc camera = {0};
    camera.struct_size = sizeof(TenonRenderCameraDesc);
    camera.position = (TenonRenderVec3){0.2f, 1.1f, 6.4f};
    camera.target = (TenonRenderVec3){0.0f, 0.0f, -0.2f};
    camera.up = (TenonRenderVec3){0.0f, 1.0f, 0.0f};
    camera.vertical_fov_degrees = 42.0f;
    camera.near_distance = 0.05f;
    camera.far_distance = 100.0f;
    camera.orthographic_height = 2.0f;
    camera.projection = TENON_RENDER_PROJECTION_PERSPECTIVE;

    TenonRenderSky sky = {0};
    sky.struct_size = sizeof(TenonRenderSky);
    sky.mode = TENON_RENDER_SKY_GRADIENT;
    sky.zenith_color = (TenonRenderVec3){0.045f, 0.09f, 0.22f};
    sky.horizon_color = (TenonRenderVec3){0.48f, 0.56f, 0.68f};
    sky.ground_color = (TenonRenderVec3){0.035f, 0.035f, 0.04f};
    sky.sun_direction = (TenonRenderVec3){0.35f, 0.8f, 0.3f};
    sky.sun_color = (TenonRenderVec3){1.0f, 0.82f, 0.6f};
    sky.sun_intensity = 3.0f;
    sky.sun_angular_radius_degrees = 1.2f;
    sky.horizon_exponent = 2.4f;

    TenonRenderLight lights[3] = {0};
    lights[0].struct_size = sizeof(TenonRenderLight);
    lights[0].type = TENON_RENDER_LIGHT_DIRECTIONAL;
    lights[0].direction = (TenonRenderVec3){-0.35f, -0.8f, -0.3f};
    lights[0].color = (TenonRenderVec3){1.0f, 0.78f, 0.55f};
    lights[0].intensity = 4.0f;
    lights[0].angular_radius_degrees = 1.2f;
    lights[1].struct_size = sizeof(TenonRenderLight);
    lights[1].type = TENON_RENDER_LIGHT_POINT;
    lights[1].position = (TenonRenderVec3){-3.5f, 1.8f, 3.0f};
    lights[1].color = (TenonRenderVec3){0.2f, 0.62f, 1.0f};
    lights[1].intensity = 4.0f;
    lights[1].range = 14.0f;
    lights[1].shadow_flags = TENON_RENDER_LIGHT_SHADOW_DISABLED;
    lights[2].struct_size = sizeof(TenonRenderLight);
    lights[2].type = TENON_RENDER_LIGHT_SPOT;
    lights[2].position = (TenonRenderVec3){3.4f, 2.2f, 2.4f};
    lights[2].direction = (TenonRenderVec3){-0.4f, -0.8f, -0.45f};
    lights[2].color = (TenonRenderVec3){1.0f, 0.35f, 0.12f};
    lights[2].intensity = 5.0f;
    lights[2].range = 12.0f;
    lights[2].shadow_flags = TENON_RENDER_LIGHT_SHADOW_DISABLED;
    lights[2].inner_cone_degrees = 18.0f;
    lights[2].outer_cone_degrees = 60.0f;

    TenonRenderFrameDesc frame = {0};
    frame.struct_size = sizeof(TenonRenderFrameDesc);
    frame.geometry = geometry;
    frame.materials = materials;
    frame.camera = &camera;
    frame.lights = lights;
    frame.light_count = 3u;
    frame.environment = (TenonRenderVec3){0.02f, 0.03f, 0.05f};
    frame.sky = &sky;
    frame.random_seed = 2026;
    frame.exposure_ev = 0.0f;
    frame.max_path_depth = 7;
    frame.cluster_grid_x = 16;
    frame.cluster_grid_y = 9;
    frame.cluster_grid_z = 24;

    TenonRenderImageDesc image_desc = {0};
    image_desc.struct_size = sizeof(TenonRenderImageDesc);
    image_desc.extent = (TenonRenderExtent){options.width * options.ssaa,
                                            options.height * options.ssaa};
    image_desc.output_extent =
        (TenonRenderExtent){options.width, options.height};
    image_desc.format = TENON_RENDER_IMAGE_RGBA8_UNORM;
    image_desc.samples_per_pixel = options.samples;
    TenonRenderImage* image = tenon_render_image_create(&image_desc);

    TenonRenderOfflineDesc offline_desc = {0};
    offline_desc.struct_size = sizeof(TenonRenderOfflineDesc);
    offline_desc.path = strcmp(options.path, "vulkan") == 0
                            ? TENON_RENDER_PATH_VULKAN_RAY_TRACING
                            : TENON_RENDER_PATH_CPU_REFERENCE_RAY_TRACING;
    offline_desc.enable_denoising = gpu ? 0 : options.denoise;
    TenonRenderOffline* offline = NULL;
    if (image != NULL) {
        offline = tenon_render_offline_create(&offline_desc);
    }
    if (image == NULL || offline == NULL) {
        fprintf(stderr, "offline: %s\n", tenon_last_error());
        tenon_render_image_destroy(image);
        tenon_render_offline_destroy(offline);
        tenon_render_material_library_destroy(materials);
        tenon_render_geometry_library_destroy(geometry);
        return 1;
    }
    if (tenon_render_offline_render(offline, &frame, image) != TENON_OK) {
        fprintf(stderr, "render: %s\n", tenon_last_error());
        tenon_render_offline_destroy(offline);
        tenon_render_image_destroy(image);
        tenon_render_material_library_destroy(materials);
        tenon_render_geometry_library_destroy(geometry);
        return 1;
    }

    TenonRenderImageExportDesc export_desc = {0};
    export_desc.struct_size = sizeof(TenonRenderImageExportDesc);
    export_desc.path = options.output;
    export_desc.compression_level = 8;
    export_desc.overwrite = 1;
    export_desc.tone_mapper = TENON_RENDER_TONE_MAPPER_PBR_NEUTRAL;
    export_desc.exposure_ev = 0.0f;
    if (tenon_render_image_export(image, &export_desc) != TENON_OK) {
        fprintf(stderr, "export: %s\n", tenon_last_error());
        tenon_render_offline_destroy(offline);
        tenon_render_image_destroy(image);
        tenon_render_material_library_destroy(materials);
        tenon_render_geometry_library_destroy(geometry);
        return 1;
    }
    printf("wrote %s (%ux%u, %u spp, %ux SSAA, %s)\n", options.output,
           options.width, options.height, options.samples, options.ssaa,
           options.path);
    tenon_render_offline_destroy(offline);
    tenon_render_image_destroy(image);
    tenon_render_material_library_destroy(materials);
    tenon_render_geometry_library_destroy(geometry);
    return 0;
}
