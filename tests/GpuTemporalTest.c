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

static TenonRenderCameraDesc camera(float x)
{
    TenonRenderCameraDesc desc = {0};
    desc.struct_size = sizeof(TenonRenderCameraDesc);
    desc.position = (TenonRenderVec3){x, 0.4f, 3.0f};
    desc.target = (TenonRenderVec3){0.0f, 0.2f, 0.0f};
    desc.up = (TenonRenderVec3){0.0f, 1.0f, 0.0f};
    desc.vertical_fov_degrees = 45.0f;
    desc.near_distance = 0.01f;
    desc.far_distance = 100.0f;
    desc.orthographic_height = 2.0f;
    desc.projection = TENON_RENDER_PROJECTION_PERSPECTIVE;
    return desc;
}

static int build_scene(TenonRenderGeometryLibrary** geometry,
                       TenonRenderMaterialLibrary** materials,
                       TenonRenderLight* light)
{
    TenonRenderGeometryLibraryDesc geometry_desc = {
        sizeof(TenonRenderGeometryLibraryDesc), 2, 3};
    TenonRenderMaterialLibraryDesc material_desc = {
        sizeof(TenonRenderMaterialLibraryDesc), 2};
    *geometry = tenon_render_geometry_library_create(&geometry_desc);
    *materials = tenon_render_material_library_create(&material_desc);
    CHECK(*geometry != NULL && *materials != NULL);
    uint32_t cube = 0;
    uint32_t sphere = 0;
    CHECK(tenon_render_geometry_library_add_primitive(
              *geometry, TENON_RENDER_PRIMITIVE_CUBE, 1.0f, &cube) == TENON_OK);
    CHECK(tenon_render_geometry_library_add_primitive(
              *geometry, TENON_RENDER_PRIMITIVE_SPHERE, 2.0f, &sphere) ==
          TENON_OK);
    TenonRenderInstanceDesc instance = {0};
    instance.struct_size = sizeof(TenonRenderInstanceDesc);
    instance.transform.rotation.w = 1.0f;
    instance.transform.scale = (TenonRenderVec3){1.0f, 1.0f, 1.0f};
    instance.mesh_index = cube;
    instance.visibility_mask = 1;
    instance.base_color = (TenonRenderVec3){0.8f, 0.35f, 0.1f};
    instance.material_index = UINT32_MAX;
    uint32_t index = 0;
    CHECK(tenon_render_geometry_library_add_instance(*geometry, &instance,
                                                     &index) == TENON_OK);
    instance.mesh_index = sphere;
    instance.transform.position = (TenonRenderVec3){1.2f, 0.2f, 0.4f};
    instance.base_color = (TenonRenderVec3){0.2f, 0.5f, 0.7f};
    CHECK(tenon_render_geometry_library_add_instance(*geometry, &instance,
                                                     &index) == TENON_OK);
    light->struct_size = sizeof(TenonRenderLight);
    light->type = TENON_RENDER_LIGHT_DIRECTIONAL;
    light->direction = (TenonRenderVec3){-0.3f, -0.8f, -0.4f};
    light->color = (TenonRenderVec3){3.0f, 3.0f, 3.0f};
    light->intensity = 1.0f;
    return 0;
}

static int render(TenonRenderOffline* offline, TenonRenderFrameDesc* frame,
                  TenonRenderImage* image, unsigned char* pixels,
                  size_t bytes)
{
    CHECK(tenon_render_offline_render(offline, frame, image) == TENON_OK);
    CHECK(tenon_render_image_get_pixels(image, pixels, bytes) == TENON_OK);
    return 0;
}

int main(void)
{
    TenonRenderGeometryLibrary* geometry = NULL;
    TenonRenderMaterialLibrary* materials = NULL;
    TenonRenderLight light = {0};
    if (build_scene(&geometry, &materials, &light) != 0) {
        return 1;
    }
    TenonRenderCameraDesc first_camera = camera(0.0f);
    TenonRenderCameraDesc second_camera = camera(0.12f);
    TenonRenderFrameDesc frame = {0};
    frame.struct_size = sizeof(TenonRenderFrameDesc);
    frame.geometry = geometry;
    frame.materials = materials;
    frame.camera = &first_camera;
    frame.lights = &light;
    frame.light_count = 1;
    frame.environment = (TenonRenderVec3){0.02f, 0.03f, 0.05f};
    frame.random_seed = 33;

    TenonRenderImageDesc image_desc = {0};
    image_desc.struct_size = sizeof(TenonRenderImageDesc);
    image_desc.extent = (TenonRenderExtent){96, 64};
    image_desc.format = TENON_RENDER_IMAGE_RGBA8_UNORM;
    image_desc.samples_per_pixel = 2;
    TenonRenderImage* image = tenon_render_image_create(&image_desc);
    CHECK(image != NULL);

    TenonRenderOfflineDesc offline_desc = {0};
    offline_desc.struct_size = sizeof(TenonRenderOfflineDesc);
    offline_desc.path = TENON_RENDER_PATH_VULKAN_RAY_TRACING;
    TenonRenderOffline* temporal = tenon_render_offline_create(&offline_desc);
    TenonRenderOffline* reset = tenon_render_offline_create(&offline_desc);
    if (temporal == NULL || reset == NULL) {
        fprintf(stderr, "skip: %s\n", tenon_last_error());
        return 77;
    }
    TenonRenderFeatureSet features = {0};
    features.struct_size = sizeof(TenonRenderFeatureSet);
    CHECK(tenon_render_offline_get_features(temporal, &features) == TENON_OK);
    CHECK((features.flags & TENON_RENDER_FEATURE_TEMPORAL_RECONSTRUCTION) != 0);

    unsigned char first[96 * 64 * 4];
    unsigned char blended[96 * 64 * 4];
    unsigned char baseline[96 * 64 * 4];
    unsigned char jittered[96 * 64 * 4];
    CHECK(render(temporal, &frame, image, first, sizeof(first)) == 0);
    frame.camera = &second_camera;
    frame.previous_camera = &first_camera;
    frame.frame_index = 1;
    CHECK(render(temporal, &frame, image, blended, sizeof(blended)) == 0);

    frame.camera = &first_camera;
    frame.previous_camera = NULL;
    frame.frame_index = 0;
    CHECK(render(reset, &frame, image, first, sizeof(first)) == 0);
    frame.camera = &second_camera;
    frame.previous_camera = &first_camera;
    frame.frame_index = 1;
    frame.reset_temporal_history = 1;
    CHECK(render(reset, &frame, image, baseline, sizeof(baseline)) == 0);
    frame.jitter_x_pixels = 0.35f;
    frame.jitter_y_pixels = -0.2f;
    CHECK(render(reset, &frame, image, jittered, sizeof(jittered)) == 0);

    int differing = 0;
    for (size_t index = 0; index < sizeof(blended); ++index) {
        if (blended[index] != baseline[index]) {
            ++differing;
        }
    }
    int jitter_differing = 0;
    for (size_t index = 0; index < sizeof(jittered); ++index) {
        if (jittered[index] != baseline[index]) {
            ++jitter_differing;
        }
    }
    fprintf(stderr, "temporal/reset differing=%d, jitter differing=%d\n",
            differing, jitter_differing);
    CHECK(differing > 20);
    CHECK(jitter_differing > 20);
    tenon_render_offline_destroy(temporal);
    tenon_render_offline_destroy(reset);
    tenon_render_image_destroy(image);
    tenon_render_material_library_destroy(materials);
    tenon_render_geometry_library_destroy(geometry);
    return 0;
}
