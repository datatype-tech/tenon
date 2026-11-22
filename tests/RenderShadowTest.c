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

static int add_instance(TenonRenderGeometryLibrary* geometry, uint32_t mesh,
                        float x, float y, float z)
{
    TenonRenderInstanceDesc instance = {0};
    instance.struct_size = sizeof(TenonRenderInstanceDesc);
    instance.transform.position = (TenonRenderVec3){x, y, z};
    instance.transform.rotation.w = 1.0f;
    instance.transform.scale = (TenonRenderVec3){1.0f, 1.0f, 1.0f};
    instance.mesh_index = mesh;
    instance.visibility_mask = 1;
    instance.base_color = (TenonRenderVec3){0.8f, 0.3f, 0.2f};
    instance.material_index = UINT32_MAX;
    uint32_t index = 0;
    CHECK(tenon_render_geometry_library_add_instance(geometry, &instance,
                                                     &index) == TENON_OK);
    return 0;
}

static int render(const TenonRenderGeometryLibrary* geometry,
                  const TenonRenderLight* light, unsigned char* pixels)
{
    TenonRenderCameraDesc camera = {0};
    camera.struct_size = sizeof(TenonRenderCameraDesc);
    camera.position = (TenonRenderVec3){0.0f, 2.5f, 4.5f};
    camera.target = (TenonRenderVec3){0.0f, 0.0f, 0.0f};
    camera.up = (TenonRenderVec3){0.0f, 1.0f, 0.0f};
    camera.vertical_fov_degrees = 45.0f;
    camera.near_distance = 0.01f;
    camera.far_distance = 100.0f;
    camera.orthographic_height = 2.0f;
    camera.projection = TENON_RENDER_PROJECTION_PERSPECTIVE;

    TenonRenderFrameDesc frame = {0};
    frame.struct_size = sizeof(TenonRenderFrameDesc);
    frame.geometry = geometry;
    frame.camera = &camera;
    frame.lights = light;
    frame.light_count = 1;
    frame.environment = (TenonRenderVec3){0.02f, 0.02f, 0.03f};
    frame.random_seed = 5;

    TenonRenderImageDesc image_desc = {0};
    image_desc.struct_size = sizeof(TenonRenderImageDesc);
    image_desc.extent = (TenonRenderExtent){128, 96};
    image_desc.format = TENON_RENDER_IMAGE_RGBA8_UNORM;
    image_desc.samples_per_pixel = 2;
    TenonRenderImage* image = tenon_render_image_create(&image_desc);
    CHECK(image != NULL);

    TenonRenderOfflineDesc offline_desc = {0};
    offline_desc.struct_size = sizeof(TenonRenderOfflineDesc);
    offline_desc.path = TENON_RENDER_PATH_CPU_REFERENCE_RAY_TRACING;
    offline_desc.worker_count = 1;
    TenonRenderOffline* offline = tenon_render_offline_create(&offline_desc);
    CHECK(offline != NULL);
    const TenonResult result = tenon_render_offline_render(offline, &frame,
                                                           image);
    if (result != TENON_OK) {
        fprintf(stderr, "render: %s\n", tenon_last_error());
        tenon_render_offline_destroy(offline);
        tenon_render_image_destroy(image);
        return 1;
    }
    CHECK(tenon_render_image_get_pixels(image, pixels, 128 * 96 * 4) ==
          TENON_OK);
    tenon_render_offline_destroy(offline);
    tenon_render_image_destroy(image);
    return 0;
}

int main(void)
{
    TenonRenderGeometryLibraryDesc library_desc = {
        sizeof(TenonRenderGeometryLibraryDesc), 2, 2};
    TenonRenderGeometryLibrary* geometry =
        tenon_render_geometry_library_create(&library_desc);
    CHECK(geometry != NULL);
    uint32_t plane = 0;
    uint32_t cube = 0;
    CHECK(tenon_render_geometry_library_add_primitive(
              geometry, TENON_RENDER_PRIMITIVE_PLANE, 8.0f, &plane) ==
          TENON_OK);
    CHECK(tenon_render_geometry_library_add_primitive(
              geometry, TENON_RENDER_PRIMITIVE_CUBE, 1.0f, &cube) ==
          TENON_OK);
    CHECK(add_instance(geometry, plane, 0.0f, 0.0f, 0.0f) == 0);
    CHECK(add_instance(geometry, cube, 0.0f, 1.0f, 0.0f) == 0);

    TenonRenderLight light = {0};
    light.struct_size = sizeof(TenonRenderLight);
    light.type = TENON_RENDER_LIGHT_DIRECTIONAL;
    light.direction = (TenonRenderVec3){0.3f, -1.0f, 0.2f};
    light.color = (TenonRenderVec3){3.0f, 3.0f, 3.0f};
    light.intensity = 1.0f;

    unsigned char shadowed[128 * 96 * 4];
    CHECK(render(geometry, &light, shadowed) == 0);
    light.shadow_flags = TENON_RENDER_LIGHT_SHADOW_DISABLED;
    unsigned char unshadowed[128 * 96 * 4];
    CHECK(render(geometry, &light, unshadowed) == 0);

    int brighter = 0;
    for (int pixel = 0; pixel < 128 * 96; ++pixel) {
        brighter += unshadowed[pixel * 4] > shadowed[pixel * 4] + 8;
    }
    fprintf(stderr, "shadow-flag brighter pixels: %d\n", brighter);
    CHECK(brighter > 100);

    tenon_render_geometry_library_destroy(geometry);
    return 0;
}
