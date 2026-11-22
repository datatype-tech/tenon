#include <tenon/TenonEngine.h>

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

int main(void)
{
    TenonRenderGeometryLibraryDesc library_desc = {
        sizeof(TenonRenderGeometryLibraryDesc), 1, 1};
    TenonRenderGeometryLibrary* geometry =
        tenon_render_geometry_library_create(&library_desc);
    CHECK(geometry != NULL);
    uint32_t sphere = 0;
    CHECK(tenon_render_geometry_library_add_primitive(
              geometry, TENON_RENDER_PRIMITIVE_SPHERE, 1.5f, &sphere) ==
          TENON_OK);

    TenonRenderInstanceDesc instance = {0};
    instance.struct_size = sizeof(TenonRenderInstanceDesc);
    instance.transform.rotation.w = 1.0f;
    instance.transform.scale = (TenonRenderVec3){1.0f, 1.0f, 1.0f};
    instance.mesh_index = sphere;
    instance.visibility_mask = 1;
    instance.base_color = (TenonRenderVec3){0.7f, 0.3f, 0.1f};
    instance.material_index = UINT32_MAX;
    uint32_t instance_index = 0;
    CHECK(tenon_render_geometry_library_add_instance(
              geometry, &instance, &instance_index) == TENON_OK);

    TenonRenderCameraDesc camera = {0};
    camera.struct_size = sizeof(TenonRenderCameraDesc);
    camera.position = (TenonRenderVec3){0.0f, 0.0f, 3.0f};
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
    light.direction = (TenonRenderVec3){-0.3f, -1.0f, -0.4f};
    light.color = (TenonRenderVec3){3.0f, 3.0f, 3.0f};
    light.intensity = 1.0f;

    TenonRenderFrameDesc frame = {0};
    frame.struct_size = sizeof(TenonRenderFrameDesc);
    frame.geometry = geometry;
    frame.camera = &camera;
    frame.lights = &light;
    frame.light_count = 1;
    frame.environment = (TenonRenderVec3){0.02f, 0.025f, 0.04f};
    frame.random_seed = 9;

    TenonRenderImageDesc image_desc = {0};
    image_desc.struct_size = sizeof(TenonRenderImageDesc);
    image_desc.extent = (TenonRenderExtent){64, 48};
    image_desc.format = TENON_RENDER_IMAGE_RGBA8_UNORM;
    image_desc.samples_per_pixel = 2;
    TenonRenderImage* image = tenon_render_image_create(&image_desc);
    CHECK(image != NULL);

    TenonRenderOfflineDesc offline_desc = {0};
    offline_desc.struct_size = sizeof(TenonRenderOfflineDesc);
    offline_desc.path = TENON_RENDER_PATH_CPU_REFERENCE_RAY_TRACING;
    offline_desc.worker_count = 1;
    offline_desc.enable_denoising = 1;
    TenonRenderOffline* offline = tenon_render_offline_create(&offline_desc);
    CHECK(offline != NULL);
    CHECK(tenon_render_offline_render(offline, &frame, image) == TENON_OK);

    unsigned char pixels[64 * 48 * 4];
    CHECK(tenon_render_image_get_pixels(image, pixels, sizeof(pixels)) ==
          TENON_OK);
    const size_t center = (24u * 64u + 32u) * 4u;
    CHECK(pixels[center] > 20);

    TenonRenderFeatureSet features = {0};
    features.struct_size = sizeof(TenonRenderFeatureSet);
    CHECK(tenon_render_offline_get_features(offline, &features) == TENON_OK);
    CHECK((features.flags & TENON_RENDER_FEATURE_DENOISING) != 0);

    tenon_render_offline_destroy(offline);
    tenon_render_image_destroy(image);
    tenon_render_geometry_library_destroy(geometry);
    return 0;
}
