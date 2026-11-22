#include <tenon/TenonEngine.h>

#include <math.h>
#include <stdio.h>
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

static TenonRenderCameraDesc make_camera(float x)
{
    TenonRenderCameraDesc camera = {0};
    camera.struct_size = sizeof(TenonRenderCameraDesc);
    camera.position = (TenonRenderVec3){x, 0.2f, 2.6f};
    camera.target = (TenonRenderVec3){0.0f, 0.0f, 0.0f};
    camera.up = (TenonRenderVec3){0.0f, 1.0f, 0.0f};
    camera.vertical_fov_degrees = 45.0f;
    camera.near_distance = 0.01f;
    camera.far_distance = 100.0f;
    camera.orthographic_height = 2.0f;
    camera.projection = TENON_RENDER_PROJECTION_PERSPECTIVE;
    return camera;
}

int main(void)
{
    TenonRenderGeometryLibraryDesc library_desc = {
        sizeof(TenonRenderGeometryLibraryDesc), 2, 1};
    TenonRenderGeometryLibrary* geometry =
        tenon_render_geometry_library_create(&library_desc);
    CHECK(geometry != NULL);

    uint32_t cube = 0;
    CHECK(tenon_render_geometry_library_add_primitive(
              geometry, TENON_RENDER_PRIMITIVE_CUBE, 1.0f, &cube) == TENON_OK);

    TenonRenderMaterialLibraryDesc material_desc = {
        sizeof(TenonRenderMaterialLibraryDesc), 1};
    TenonRenderMaterialLibrary* materials =
        tenon_render_material_library_create(&material_desc);
    CHECK(materials != NULL);
    TenonRenderMaterialDesc material = {0};
    material.struct_size = sizeof(TenonRenderMaterialDesc);
    material.base_color = (TenonRenderVec3){0.12f, 0.72f, 0.28f};
    material.roughness = 0.28f;
    material.metallic = 0.1f;
    material.ior = 1.5f;
    uint32_t material_index = 0;
    CHECK(tenon_render_material_library_add(materials, &material,
                                            &material_index) == TENON_OK);
    CHECK(material_index == 0);

    TenonRenderInstanceDesc instance = {0};
    instance.struct_size = sizeof(TenonRenderInstanceDesc);
    instance.transform = identity_transform();
    instance.mesh_index = cube;
    instance.visibility_mask = 1;
    instance.base_color = (TenonRenderVec3){0.9f, 0.2f, 0.1f};
    instance.material_index = material_index;
    uint32_t instance_index = 0;
    CHECK(tenon_render_geometry_library_add_instance(
              geometry, &instance, &instance_index) == TENON_OK);

    TenonRenderLight light = {0};
    light.struct_size = sizeof(TenonRenderLight);
    light.type = TENON_RENDER_LIGHT_DIRECTIONAL;
    light.direction = (TenonRenderVec3){-0.3f, -1.0f, -0.4f};
    light.color = (TenonRenderVec3){2.5f, 2.5f, 2.5f};
    light.intensity = 1.0f;

    const TenonRenderCameraDesc camera = make_camera(0.1f);
    const TenonRenderCameraDesc previous = make_camera(0.0f);
    TenonRenderFrameDesc frame = {0};
    frame.struct_size = sizeof(TenonRenderFrameDesc);
    frame.geometry = geometry;
    frame.materials = materials;
    frame.camera = &camera;
    frame.previous_camera = &previous;
    frame.lights = &light;
    frame.light_count = 1;
    frame.environment = (TenonRenderVec3){0.02f, 0.025f, 0.04f};
    frame.random_seed = 11;
    frame.reset_temporal_history = 1;
    frame.cluster_grid_x = 8;
    frame.cluster_grid_y = 6;
    frame.cluster_grid_z = 12;

    TenonRenderImageDesc image_desc = {0};
    image_desc.struct_size = sizeof(TenonRenderImageDesc);
    image_desc.extent = (TenonRenderExtent){80, 60};
    image_desc.output_extent = (TenonRenderExtent){40, 30};
    image_desc.format = TENON_RENDER_IMAGE_RGBA8_UNORM;
    image_desc.samples_per_pixel = 3;
    image_desc.aov_flags = TENON_RENDER_AOV_LINEAR_DEPTH |
                           TENON_RENDER_AOV_MOTION_VECTORS |
                           TENON_RENDER_AOV_NORMALS |
                           TENON_RENDER_AOV_ALBEDO |
                           TENON_RENDER_AOV_ROUGHNESS |
                           TENON_RENDER_AOV_SPECULAR_HIT_DISTANCE;
    TenonRenderImage* image = tenon_render_image_create(&image_desc);
    CHECK(image != NULL);

    TenonRenderOfflineDesc offline_desc = {0};
    offline_desc.struct_size = sizeof(TenonRenderOfflineDesc);
    offline_desc.path = TENON_RENDER_PATH_CPU_REFERENCE_RAY_TRACING;
    offline_desc.worker_count = 2;
    TenonRenderOffline* offline = tenon_render_offline_create(&offline_desc);
    CHECK(offline != NULL);
    CHECK(tenon_render_offline_render(offline, &frame, image) == TENON_OK);

    TenonRenderImageDesc output_desc = {0};
    output_desc.struct_size = sizeof(TenonRenderImageDesc);
    CHECK(tenon_render_image_get_desc(image, &output_desc) == TENON_OK);
    CHECK(output_desc.output_extent.width == 40);
    CHECK(output_desc.output_extent.height == 30);

    unsigned char pixels[40 * 30 * 4];
    CHECK(tenon_render_image_get_pixels(image, pixels, sizeof(pixels)) ==
          TENON_OK);
    const size_t center = (15u * 40u + 20u) * 4u;
    CHECK(pixels[center + 1] > pixels[center]);
    CHECK(pixels[center + 1] > 20);
    CHECK(pixels[center + 3] == 255);

    TenonRenderAovView view = {0};
    view.struct_size = sizeof(TenonRenderAovView);
    CHECK(tenon_render_image_get_aov(image, TENON_RENDER_AOV_LINEAR_DEPTH,
                                     &view) == TENON_OK);
    CHECK(view.channel_count == 1 && view.extent.width == 40);
    CHECK(view.pixels != NULL && view.pixels[15u * 40u + 20u] > 0.1f);

    view.pixels = NULL;
    CHECK(tenon_render_image_get_aov(image, TENON_RENDER_AOV_NORMALS,
                                     &view) == TENON_OK);
    CHECK(view.channel_count == 3);
    const size_t normal_index = (15u * 40u + 20u) * 3u;
    const float length = sqrtf(view.pixels[normal_index] *
                                   view.pixels[normal_index] +
                               view.pixels[normal_index + 1] *
                                   view.pixels[normal_index + 1] +
                               view.pixels[normal_index + 2] *
                                   view.pixels[normal_index + 2]);
    CHECK(length > 0.9f && length < 1.1f);

    view.pixels = NULL;
    CHECK(tenon_render_image_get_aov(image, TENON_RENDER_AOV_ALBEDO,
                                     &view) == TENON_OK);
    CHECK(view.channel_count == 4);
    const size_t albedo_index = (15u * 40u + 20u) * 4u;
    CHECK(view.pixels[albedo_index + 1] > view.pixels[albedo_index]);

    view.pixels = NULL;
    CHECK(tenon_render_image_get_aov(image, TENON_RENDER_AOV_MOTION_VECTORS,
                                     &view) == TENON_OK);
    CHECK(view.channel_count == 2);
    CHECK(fabsf(view.pixels[(15u * 40u + 20u) * 2u]) > 0.0001f);

    TenonRenderFeatureSet features = {0};
    features.struct_size = sizeof(TenonRenderFeatureSet);
    CHECK(tenon_render_offline_get_features(offline, &features) == TENON_OK);
    CHECK((features.flags & TENON_RENDER_FEATURE_RAY_TRACED_SHADOWS) != 0);
    CHECK((features.flags & TENON_RENDER_FEATURE_CLUSTERED_LIGHTING) != 0);

    tenon_render_offline_destroy(offline);
    tenon_render_image_destroy(image);
    tenon_render_material_library_destroy(materials);
    tenon_render_geometry_library_destroy(geometry);
    return 0;
}
