#include <tenon/TenonEngine.h>

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static const char* parse_output(int argc, char** argv)
{
    for (int i = 1; i + 1 < argc; ++i) {
        if (strcmp(argv[i], "--output") == 0) {
            return argv[i + 1];
        }
    }
    return "tenon_offline_cube.png";
}

static TenonRenderTransform identity_transform(void)
{
    TenonRenderTransform transform = {0};
    transform.rotation = (TenonRenderQuaternion){0.0f, 0.258819f, 0.0f, 0.965926f};
    transform.scale.x = 1.0f;
    transform.scale.y = 1.0f;
    transform.scale.z = 1.0f;
    return transform;
}

int main(int argc, char** argv)
{
    const char* output = parse_output(argc, argv);

    TenonRenderGeometryLibraryDesc library_desc = {
        sizeof(TenonRenderGeometryLibraryDesc), 4, 4};
    TenonRenderGeometryLibrary* geometry =
        tenon_render_geometry_library_create(&library_desc);
    if (geometry == NULL) {
        fprintf(stderr, "geometry: %s\n", tenon_last_error());
        return 1;
    }
    uint32_t cube = 0;
    if (tenon_render_geometry_library_add_primitive(
            geometry, TENON_RENDER_PRIMITIVE_CUBE, 1.0f, &cube) != TENON_OK) {
        fprintf(stderr, "cube: %s\n", tenon_last_error());
        tenon_render_geometry_library_destroy(geometry);
        return 1;
    }

    TenonRenderInstanceDesc instance = {0};
    instance.struct_size = sizeof(TenonRenderInstanceDesc);
    instance.transform = identity_transform();
    instance.mesh_index = cube;
    instance.visibility_mask = 1;
    instance.base_color = (TenonRenderVec3){0.78f, 0.22f, 0.10f};
    instance.material_index = UINT32_MAX;
    uint32_t instance_index = 0;
    if (tenon_render_geometry_library_add_instance(
            geometry, &instance, &instance_index) != TENON_OK) {
        fprintf(stderr, "instance: %s\n", tenon_last_error());
        tenon_render_geometry_library_destroy(geometry);
        return 1;
    }

    TenonRenderCameraDesc camera = {0};
    camera.struct_size = sizeof(TenonRenderCameraDesc);
    camera.position = (TenonRenderVec3){0.0f, 0.0f, 2.5f};
    camera.target = (TenonRenderVec3){0.0f, 0.0f, 0.0f};
    camera.up = (TenonRenderVec3){0.0f, 1.0f, 0.0f};
    camera.vertical_fov_degrees = 45.0f;
    camera.near_distance = 0.01f;
    camera.far_distance = 100.0f;
    camera.orthographic_height = 2.0f;
    camera.projection = TENON_RENDER_PROJECTION_PERSPECTIVE;

    TenonRenderLight light = {0};
    light.struct_size = sizeof(TenonRenderLight);
    light.type = TENON_RENDER_LIGHT_DIRECTIONAL;
    light.direction = (TenonRenderVec3){-0.3f, -1.0f, -0.5f};
    light.color = (TenonRenderVec3){3.0f, 3.0f, 3.0f};
    light.intensity = 1.0f;
    TenonRenderFrameDesc frame = {0};
    frame.struct_size = sizeof(TenonRenderFrameDesc);
    frame.geometry = geometry;
    frame.camera = &camera;
    frame.lights = &light;
    frame.light_count = 1;
    frame.environment = (TenonRenderVec3){0.02f, 0.025f, 0.04f};
    frame.random_seed = 42;
    frame.exposure_ev = 0.0f;
    frame.frame_index = 0;
    frame.reset_temporal_history = 1;

    TenonRenderImageDesc image_desc = {0};
    image_desc.struct_size = sizeof(TenonRenderImageDesc);
    image_desc.extent = (TenonRenderExtent){640, 480};
    image_desc.output_extent = (TenonRenderExtent){0, 0};
    image_desc.format = TENON_RENDER_IMAGE_RGBA8_UNORM;
    image_desc.samples_per_pixel = 4;
    TenonRenderImage* image = tenon_render_image_create(&image_desc);
    if (image == NULL) {
        fprintf(stderr, "image: %s\n", tenon_last_error());
        tenon_render_geometry_library_destroy(geometry);
        return 1;
    }

    TenonRenderOfflineDesc offline_desc = {0};
    offline_desc.struct_size = sizeof(TenonRenderOfflineDesc);
    offline_desc.path = TENON_RENDER_PATH_CPU_REFERENCE_RAY_TRACING;
    offline_desc.worker_count = 0;
    TenonRenderOffline* offline = tenon_render_offline_create(&offline_desc);
    if (offline == NULL) {
        fprintf(stderr, "offline: %s\n", tenon_last_error());
        tenon_render_image_destroy(image);
        tenon_render_geometry_library_destroy(geometry);
        return 1;
    }

    if (tenon_render_offline_render(offline, &frame, image) != TENON_OK) {
        fprintf(stderr, "render: %s\n", tenon_last_error());
        tenon_render_offline_destroy(offline);
        tenon_render_image_destroy(image);
        tenon_render_geometry_library_destroy(geometry);
        return 1;
    }

    TenonRenderImageExportDesc export_desc = {0};
    export_desc.struct_size = sizeof(TenonRenderImageExportDesc);
    export_desc.path = output;
    export_desc.compression_level = 8;
    export_desc.overwrite = 1;
    export_desc.tone_mapper = TENON_RENDER_TONE_MAPPER_ACES_FITTED;
    export_desc.exposure_ev = 0.0f;
    if (tenon_render_image_export(image, &export_desc) != TENON_OK) {
        fprintf(stderr, "export: %s\n", tenon_last_error());
        tenon_render_offline_destroy(offline);
        tenon_render_image_destroy(image);
        tenon_render_geometry_library_destroy(geometry);
        return 1;
    }

    printf("wrote %s (%ux%u, %u spp)\n", output, image_desc.extent.width,
           image_desc.extent.height, image_desc.samples_per_pixel);
    tenon_render_offline_destroy(offline);
    tenon_render_image_destroy(image);
    tenon_render_geometry_library_destroy(geometry);
    return 0;
}
