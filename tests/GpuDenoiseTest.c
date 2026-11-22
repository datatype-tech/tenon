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

static TenonRenderOffline* make_renderer(int denoise)
{
    TenonRenderOfflineDesc desc = {0};
    desc.struct_size = sizeof(TenonRenderOfflineDesc);
    desc.path = TENON_RENDER_PATH_VULKAN_RAY_TRACING;
    desc.enable_denoising = denoise;
    return tenon_render_offline_create(&desc);
}

static int render(TenonRenderOffline* offline, TenonRenderFrameDesc* frame,
                  TenonRenderImage* image, unsigned char* pixels)
{
    if (tenon_render_offline_render(offline, frame, image) != TENON_OK) {
        fprintf(stderr, "render: %s\n", tenon_last_error());
        return 1;
    }
    if (tenon_render_image_get_pixels(image, pixels, 96u * 64u * 4u) !=
        TENON_OK) {
        fprintf(stderr, "pixels: %s\n", tenon_last_error());
        return 1;
    }
    return 0;
}

static double local_variation(const unsigned char* pixels, uint32_t y0,
                              uint32_t y1)
{
    double sum = 0.0;
    for (uint32_t y = y0; y < y1; ++y) {
        for (uint32_t x = 1; x < 95; ++x) {
            const size_t center = ((size_t)y * 96u + x) * 4u;
            const size_t left = center - 4u;
            const size_t right = center + 4u;
            const double luminance = 0.2126 * pixels[center] +
                                     0.7152 * pixels[center + 1u] +
                                     0.0722 * pixels[center + 2u];
            const double neighbor = 0.5 *
                                    (0.2126 *
                                         (pixels[left] + pixels[right]) +
                                     0.7152 * (pixels[left + 1u] +
                                               pixels[right + 1u]) +
                                     0.0722 * (pixels[left + 2u] +
                                               pixels[right + 2u]));
            sum += fabs(luminance - neighbor);
        }
    }
    return sum;
}

int main(void)
{
    TenonRenderGeometryLibraryDesc geometry_desc = {
        sizeof(TenonRenderGeometryLibraryDesc), 2, 2};
    TenonRenderGeometryLibrary* geometry =
        tenon_render_geometry_library_create(&geometry_desc);
    CHECK(geometry != NULL);
    uint32_t plane = 0;
    uint32_t sphere = 0;
    CHECK(tenon_render_geometry_library_add_primitive(
              geometry, TENON_RENDER_PRIMITIVE_PLANE, 12.0f, &plane) ==
          TENON_OK);
    CHECK(tenon_render_geometry_library_add_primitive(
              geometry, TENON_RENDER_PRIMITIVE_SPHERE, 1.5f, &sphere) ==
          TENON_OK);
    TenonRenderInstanceDesc instance = {0};
    instance.struct_size = sizeof(TenonRenderInstanceDesc);
    instance.transform.rotation.w = 1.0f;
    instance.transform.scale = (TenonRenderVec3){1.0f, 1.0f, 1.0f};
    instance.visibility_mask = 1;
    instance.material_index = UINT32_MAX;
    uint32_t index = 0;
    instance.mesh_index = plane;
    instance.base_color = (TenonRenderVec3){0.42f, 0.44f, 0.47f};
    CHECK(tenon_render_geometry_library_add_instance(
              geometry, &instance, &index) == TENON_OK);
    instance.mesh_index = sphere;
    instance.transform.position = (TenonRenderVec3){0.0f, 1.5f, 0.0f};
    instance.base_color = (TenonRenderVec3){0.66f, 0.31f, 0.18f};
    CHECK(tenon_render_geometry_library_add_instance(
              geometry, &instance, &index) == TENON_OK);

    TenonRenderCameraDesc camera = {0};
    camera.struct_size = sizeof(TenonRenderCameraDesc);
    camera.position = (TenonRenderVec3){0.0f, 1.7f, 5.4f};
    camera.target = (TenonRenderVec3){0.0f, 1.0f, 0.0f};
    camera.up = (TenonRenderVec3){0.0f, 1.0f, 0.0f};
    camera.vertical_fov_degrees = 45.0f;
    camera.near_distance = 0.01f;
    camera.far_distance = 100.0f;
    camera.orthographic_height = 2.0f;
    camera.projection = TENON_RENDER_PROJECTION_PERSPECTIVE;

    TenonRenderSky sky = {0};
    sky.struct_size = sizeof(TenonRenderSky);
    sky.mode = TENON_RENDER_SKY_GRADIENT;
    sky.zenith_color = (TenonRenderVec3){0.08f, 0.12f, 0.2f};
    sky.horizon_color = (TenonRenderVec3){0.38f, 0.42f, 0.48f};
    sky.ground_color = (TenonRenderVec3){0.02f, 0.02f, 0.025f};
    sky.sun_direction = (TenonRenderVec3){-0.4f, 0.8f, 0.25f};
    sky.sun_color = (TenonRenderVec3){0.9f, 0.8f, 0.65f};
    sky.sun_intensity = 1.0f;
    sky.sun_angular_radius_degrees = 2.0f;
    sky.horizon_exponent = 2.5f;

    TenonRenderLight light = {0};
    light.struct_size = sizeof(TenonRenderLight);
    light.type = TENON_RENDER_LIGHT_POINT;
    light.position = (TenonRenderVec3){-2.2f, 3.4f, 2.8f};
    light.color = (TenonRenderVec3){1.0f, 0.82f, 0.62f};
    light.intensity = 18.0f;
    light.range = 20.0f;
    light.angular_radius_degrees = 7.0f;

    TenonRenderFrameDesc frame = {0};
    frame.struct_size = sizeof(TenonRenderFrameDesc);
    frame.geometry = geometry;
    frame.camera = &camera;
    frame.lights = &light;
    frame.light_count = 1;
    frame.environment = (TenonRenderVec3){0.025f, 0.03f, 0.04f};
    frame.sky = &sky;
    frame.random_seed = 4711;
    frame.max_path_depth = 4;

    TenonRenderImageDesc image_desc = {0};
    image_desc.struct_size = sizeof(TenonRenderImageDesc);
    image_desc.extent = (TenonRenderExtent){96, 64};
    image_desc.format = TENON_RENDER_IMAGE_RGBA8_UNORM;
    image_desc.samples_per_pixel = 1;
    TenonRenderImage* image = tenon_render_image_create(&image_desc);
    CHECK(image != NULL);

    unsigned char raw[96u * 64u * 4u];
    TenonRenderOffline* raw_offline = make_renderer(0);
    if (raw_offline == NULL) {
        fprintf(stderr, "skip: %s\n", tenon_last_error());
        tenon_render_image_destroy(image);
        tenon_render_geometry_library_destroy(geometry);
        return 77;
    }
    if (render(raw_offline, &frame, image, raw) != 0) {
        return 1;
    }
    tenon_render_offline_destroy(raw_offline);

    unsigned char denoised[96u * 64u * 4u];
    TenonRenderOffline* offline = make_renderer(1);
    CHECK(offline != NULL);
    if (render(offline, &frame, image, denoised) != 0) {
        return 1;
    }

    TenonRenderFeatureSet features = {0};
    features.struct_size = sizeof(TenonRenderFeatureSet);
    CHECK(tenon_render_offline_get_features(offline, &features) == TENON_OK);
    CHECK((features.flags & TENON_RENDER_FEATURE_DENOISING) != 0);
    CHECK((features.flags & TENON_RENDER_FEATURE_GPU_DENOISING) != 0);

    const double raw_variation = local_variation(raw, 28, 60);
    const double denoised_variation = local_variation(denoised, 28, 60);
    unsigned changed = 0;
    for (size_t i = 0; i < sizeof(raw); ++i) {
        if (raw[i] != denoised[i]) {
            ++changed;
        }
    }
    printf("gpu denoise device=%s raw_variation=%.0f denoised=%.0f "
           "changed=%u\n",
           features.device_name, raw_variation, denoised_variation, changed);
    CHECK(denoised_variation < raw_variation);
    CHECK(changed > 1000);

    tenon_render_offline_destroy(offline);
    tenon_render_image_destroy(image);
    tenon_render_geometry_library_destroy(geometry);
    printf("GPU denoise test passed\n");
    return 0;
}
