#include <tenon/TenonEngine.h>

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define CHECK(condition)                                                       \
    do {                                                                       \
        if (!(condition)) {                                                    \
            fprintf(stderr, "check failed at line %d: %s\n", __LINE__,         \
                    #condition);                                               \
            return 1;                                                          \
        }                                                                      \
    } while (0)

static TenonRenderTransform identity_transform(void)
{
    TenonRenderTransform transform = {0};
    transform.rotation.w = 1.0f;
    transform.scale = (TenonRenderVec3){1.0f, 1.0f, 1.0f};
    return transform;
}

int main(void)
{
    const char* path = "tenon_offline_cube_test.png";
    remove(path);

    TenonRenderGeometryLibraryDesc library_desc = {
        sizeof(TenonRenderGeometryLibraryDesc), 2, 2};
    TenonRenderGeometryLibrary* geometry =
        tenon_render_geometry_library_create(&library_desc);
    CHECK(geometry != NULL);

    uint32_t cube = 0;
    CHECK(tenon_render_geometry_library_add_primitive(
              geometry, TENON_RENDER_PRIMITIVE_CUBE, 1.0f, &cube) == TENON_OK);

    TenonRenderInstanceDesc instance = {0};
    instance.struct_size = sizeof(TenonRenderInstanceDesc);
    instance.transform = identity_transform();
    instance.mesh_index = cube;
    instance.visibility_mask = 1;
    instance.base_color = (TenonRenderVec3){0.8f, 0.2f, 0.1f};
    instance.material_index = UINT32_MAX;
    uint32_t instance_index = 0;
    CHECK(tenon_render_geometry_library_add_instance(
              geometry, &instance, &instance_index) == TENON_OK);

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

    TenonRenderCamera* camera_object = tenon_render_camera_create(NULL);
    CHECK(camera_object != NULL);
    TenonRenderCameraDesc camera_copy = {0};
    camera_copy.struct_size = sizeof(TenonRenderCameraDesc);
    CHECK(tenon_render_camera_get_desc(camera_object, &camera_copy) == TENON_OK);
    CHECK(camera_copy.vertical_fov_degrees > 0.0f);
    CHECK(tenon_render_camera_set_projection(
              camera_object, TENON_RENDER_PROJECTION_ORTHOGRAPHIC, 45.0f,
              3.0f, 0.1f, 50.0f) == TENON_OK);
    CHECK(tenon_render_camera_set_projection(
              camera_object, TENON_RENDER_PROJECTION_PERSPECTIVE, 45.0f,
              3.0f, 0.1f, 50.0f) == TENON_OK);
    tenon_render_camera_destroy(camera_object);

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
    frame.random_seed = 7;
    frame.reset_temporal_history = 1;

    TenonRenderImageDesc image_desc = {0};
    image_desc.struct_size = sizeof(TenonRenderImageDesc);
    image_desc.extent = (TenonRenderExtent){96, 64};
    image_desc.format = TENON_RENDER_IMAGE_RGBA8_UNORM;
    image_desc.samples_per_pixel = 2;
    TenonRenderImage* image = tenon_render_image_create(&image_desc);
    CHECK(image != NULL);

    TenonRenderOfflineDesc offline_desc = {0};
    offline_desc.struct_size = sizeof(TenonRenderOfflineDesc);
    offline_desc.path = TENON_RENDER_PATH_CPU_REFERENCE_RAY_TRACING;
    TenonRenderOffline* offline = tenon_render_offline_create(&offline_desc);
    CHECK(offline != NULL);
    CHECK(tenon_render_offline_render(offline, &frame, image) == TENON_OK);

    unsigned char pixels[96 * 64 * 4];
    CHECK(tenon_render_image_get_pixels(image, pixels, sizeof(pixels)) ==
          TENON_OK);
    const size_t center = (32u * 96u + 48u) * 4u;
    fprintf(stderr, "center rgba: %u %u %u %u\n", pixels[center],
            pixels[center + 1], pixels[center + 2], pixels[center + 3]);
    CHECK(pixels[center] > pixels[center + 2]);
    CHECK(pixels[center] > 20);
    CHECK(pixels[center + 3] == 255);

    TenonRenderImageExportDesc export_desc = {0};
    export_desc.struct_size = sizeof(TenonRenderImageExportDesc);
    export_desc.path = path;
    export_desc.compression_level = 6;
    export_desc.overwrite = 1;
    export_desc.tone_mapper = TENON_RENDER_TONE_MAPPER_ACES_FITTED;
    CHECK(tenon_render_image_export(image, &export_desc) == TENON_OK);
    FILE* file = fopen(path, "rb");
    CHECK(file != NULL);
    fseek(file, 0, SEEK_END);
    CHECK(ftell(file) > 8);
    fclose(file);
    remove(path);

    TenonRenderFeatureSet features = {0};
    features.struct_size = sizeof(TenonRenderFeatureSet);
    CHECK(tenon_render_offline_get_features(offline, &features) == TENON_OK);
    fprintf(stderr, "features: 0x%x, device: %s\n", features.flags,
            features.device_name);
    CHECK((features.flags & TENON_RENDER_FEATURE_RAY_TRACED_SHADOWS) != 0);
    CHECK((features.flags & TENON_RENDER_FEATURE_CLUSTERED_LIGHTING) != 0);

    tenon_render_offline_destroy(offline);
    tenon_render_image_destroy(image);
    tenon_render_geometry_library_destroy(geometry);
    return 0;
}
