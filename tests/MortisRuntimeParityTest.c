#include <tenon/TenonEngine.h>
#include <tenon/TenonMortis.h>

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

int main(void)
{
    TenonEngineDesc engine_desc = {
        sizeof(TenonEngineDesc), "Tenon parity", 1, TENON_API_VERSION, 0};
    TenonEngine* engine = tenon_engine_create(&engine_desc);
    CHECK(engine != NULL);
    CHECK(tenon_engine_initialize(engine) == TENON_OK);
    TenonWindowDesc window_desc = {
        sizeof(TenonWindowDesc), "Tenon parity", 320, 180, 0, 0};
    TenonWindow* window = tenon_window_create(engine, &window_desc);
    CHECK(window != NULL);
    TenonRendererDesc renderer_desc = {sizeof(TenonRendererDesc), 1};
    TenonRenderer* renderer =
        tenon_renderer_create(engine, window, &renderer_desc);
    CHECK(renderer != NULL);

    TenonMortisCapabilities caps = {0};
    caps.struct_size = sizeof(caps);
    CHECK(tenon_renderer_mortis_capabilities(renderer, &caps) == TENON_OK);
    if (!caps.ray_tracing_supported) {
        fprintf(stderr, "skip: ray tracing unavailable\n");
        tenon_renderer_destroy(renderer);
        tenon_window_destroy(window);
        tenon_engine_shutdown(engine);
        tenon_engine_destroy(engine);
        return 77;
    }

    TenonMortisDesc mortis_desc = {sizeof(TenonMortisDesc), 2};
    TenonMortis* mortis = tenon_mortis_create(renderer, &mortis_desc);
    CHECK(mortis != NULL);

    TenonRenderGeometryLibraryDesc library_desc = {
        sizeof(TenonRenderGeometryLibraryDesc), 2, 1};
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
    frame.exposure_ev = 0.0f;

    TenonRenderImageDesc image_desc = {0};
    image_desc.struct_size = sizeof(TenonRenderImageDesc);
    image_desc.format = TENON_RENDER_IMAGE_RGBA8_UNORM;
    image_desc.samples_per_pixel = 2;

    const TenonResult window_result =
        tenon_mortis_render_frame(mortis, &frame, &image_desc);
    if (window_result != TENON_OK) {
        fprintf(stderr, "window render: %s\n", tenon_last_error());
        return 1;
    }
    unsigned char window_pixels[320 * 180 * 4];
    uint32_t width = 0;
    uint32_t height = 0;
    CHECK(tenon_mortis_read_pixels(mortis, window_pixels, sizeof(window_pixels),
                                   &width, &height) == TENON_OK);
    CHECK(width == 320 && height == 180);

    TenonRenderOfflineDesc offline_desc = {0};
    offline_desc.struct_size = sizeof(TenonRenderOfflineDesc);
    offline_desc.path = TENON_RENDER_PATH_VULKAN_RAY_TRACING;
    TenonRenderOffline* offline = tenon_render_offline_create(&offline_desc);
    CHECK(offline != NULL);
    image_desc.extent = (TenonRenderExtent){320, 180};
    image_desc.output_extent = (TenonRenderExtent){320, 180};
    TenonRenderImage* image = tenon_render_image_create(&image_desc);
    CHECK(image != NULL);
    CHECK(tenon_render_offline_render(offline, &frame, image) == TENON_OK);
    unsigned char offline_pixels[320 * 180 * 4];
    CHECK(tenon_render_image_get_pixels(image, offline_pixels,
                                        sizeof(offline_pixels)) == TENON_OK);

    int differing = 0;
    for (size_t index = 0; index < sizeof(window_pixels); ++index) {
        if (window_pixels[index] != offline_pixels[index]) {
            ++differing;
        }
    }
    fprintf(stderr, "window/offline differing bytes: %d\n", differing);
    CHECK(differing == 0);

    tenon_window_set_size(window, 240, 135);
    TenonRenderImageDesc resized_image = {0};
    resized_image.struct_size = sizeof(TenonRenderImageDesc);
    resized_image.format = TENON_RENDER_IMAGE_RGBA8_UNORM;
    resized_image.samples_per_pixel = 1;
    CHECK(tenon_mortis_render_frame(mortis, &frame, &resized_image) ==
          TENON_OK);
    unsigned char resized_pixels[240 * 135 * 4];
    CHECK(tenon_mortis_read_pixels(mortis, resized_pixels,
                                   sizeof(resized_pixels), &width,
                                   &height) == TENON_OK);
    CHECK(width == 240 && height == 135);
    fprintf(stderr, "resized window pixels: %ux%u\n", width, height);

    tenon_render_image_destroy(image);
    tenon_render_offline_destroy(offline);
    tenon_render_geometry_library_destroy(geometry);
    tenon_mortis_destroy(mortis);
    tenon_renderer_destroy(renderer);
    tenon_window_destroy(window);
    tenon_engine_shutdown(engine);
    tenon_engine_destroy(engine);
    return 0;
}
