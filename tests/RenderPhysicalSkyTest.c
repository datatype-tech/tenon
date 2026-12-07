#include <tenon/TenonEngine.h>

#include <math.h>
#include <stdio.h>
#include <string.h>

#define CHECK(condition)                                                               \
    do {                                                                               \
        if (!(condition)) {                                                            \
            fprintf(stderr, "check failed at line %d: %s\n", __LINE__, #condition);    \
            return 1;                                                                  \
        }                                                                              \
    } while (0)

static TenonRenderTransform identity_transform(void) {
    TenonRenderTransform transform = {0};
    transform.rotation.w = 1.0f;
    transform.scale = (TenonRenderVec3){1.0f, 1.0f, 1.0f};
    return transform;
}

static float luminance(const float* rgb) {
    return 0.2126f * rgb[0] + 0.7152f * rgb[1] + 0.0722f * rgb[2];
}

static int render_view(TenonRenderOffline* offline,
                       TenonRenderGeometryLibrary* geometry, const TenonRenderSky* sky,
                       TenonRenderVec3 target, float fov, float* rgb) {
    TenonRenderCameraDesc camera = {0};
    camera.struct_size = sizeof(camera);
    camera.target = target;
    camera.up = fabsf(target.y) > 0.9f ? (TenonRenderVec3){0.0f, 0.0f, 1.0f}
                                       : (TenonRenderVec3){0.0f, 1.0f, 0.0f};
    camera.vertical_fov_degrees = fov;
    camera.near_distance = 0.01f;
    camera.far_distance = 100.0f;
    camera.orthographic_height = 2.0f;
    camera.projection = TENON_RENDER_PROJECTION_PERSPECTIVE;

    TenonRenderFrameDesc frame = {0};
    frame.struct_size = sizeof(frame);
    frame.geometry = geometry;
    frame.camera = &camera;
    frame.environment = (TenonRenderVec3){0.0f, 0.0f, 0.0f};
    frame.sky = sky;
    frame.random_seed = 11;
    frame.max_path_depth = 1;

    TenonRenderImageDesc image_desc = {0};
    image_desc.struct_size = sizeof(image_desc);
    image_desc.extent = (TenonRenderExtent){24, 24};
    image_desc.format = TENON_RENDER_IMAGE_RGBA32_FLOAT;
    image_desc.samples_per_pixel = 4;
    TenonRenderImage* image = tenon_render_image_create(&image_desc);
    CHECK(image != NULL);
    if (tenon_render_offline_render(offline, &frame, image) != TENON_OK) {
        fprintf(stderr, "render: %s\n", tenon_last_error());
        return 1;
    }
    float pixels[24 * 24 * 4];
    CHECK(tenon_render_image_get_pixels(image, pixels, sizeof(pixels)) == TENON_OK);
    const size_t center = ((size_t)12 * 24u + 12u) * 4u;
    rgb[0] = pixels[center];
    rgb[1] = pixels[center + 1];
    rgb[2] = pixels[center + 2];
    tenon_render_image_destroy(image);
    return 0;
}

int main(void) {
    TenonRenderGeometryLibraryDesc library_desc = {0};
    library_desc.struct_size = sizeof(library_desc);
    library_desc.max_meshes = 1;
    library_desc.max_instances = 1;
    TenonRenderGeometryLibrary* geometry =
        tenon_render_geometry_library_create(&library_desc);
    CHECK(geometry != NULL);
    uint32_t cube = 0;
    CHECK(tenon_render_geometry_library_add_primitive(
              geometry, TENON_RENDER_PRIMITIVE_CUBE, 1.0f, &cube) == TENON_OK);
    TenonRenderInstanceDesc instance = {0};
    instance.struct_size = sizeof(instance);
    instance.transform = identity_transform();
    instance.transform.position = (TenonRenderVec3){0.0f, -8.0f, 0.0f};
    instance.mesh_index = cube;
    instance.visibility_mask = 1;
    instance.base_color = (TenonRenderVec3){0.5f, 0.5f, 0.5f};
    instance.material_index = UINT32_MAX;
    uint32_t instance_index = 0;
    CHECK(tenon_render_geometry_library_add_instance(geometry, &instance,
                                                     &instance_index) == TENON_OK);

    TenonRenderOfflineDesc offline_desc = {0};
    offline_desc.struct_size = sizeof(offline_desc);
    offline_desc.path = TENON_RENDER_PATH_CPU_REFERENCE_RAY_TRACING;
    offline_desc.worker_count = 1;
    TenonRenderOffline* offline = tenon_render_offline_create(&offline_desc);
    CHECK(offline != NULL);

    TenonRenderSky sky = {0};
    sky.struct_size = sizeof(sky);
    sky.mode = TENON_RENDER_SKY_GRADIENT;
    sky.zenith_color = (TenonRenderVec3){0.05f, 0.16f, 0.40f};
    sky.horizon_color = (TenonRenderVec3){0.46f, 0.61f, 0.82f};
    sky.ground_color = (TenonRenderVec3){0.15f, 0.13f, 0.10f};
    sky.sun_direction = (TenonRenderVec3){0.25f, 0.45f, 0.86f};
    sky.sun_color = (TenonRenderVec3){1.0f, 0.96f, 0.90f};
    sky.sun_intensity = 4.0f;
    sky.sun_angular_radius_degrees = 0.53f;
    sky.horizon_exponent = 1.6f;

    float gradient[3];
    CHECK(render_view(offline, geometry, &sky, sky.sun_direction, 4.0f, gradient) == 0);
    const float gradient_luma = luminance(gradient);
    fprintf(stderr, "gradient sun rgb %g %g %g luma %g\n", gradient[0], gradient[1],
            gradient[2], gradient_luma);
    CHECK(gradient_luma > 1.0f && gradient_luma < 40.0f);

    sky.mode = TENON_RENDER_SKY_PHYSICAL;
    float zenith[3];
    float horizon[3];
    float toward[3];
    float away[3];
    float disk[3];
    CHECK(render_view(offline, geometry, &sky, (TenonRenderVec3){0.0f, 1.0f, 0.0f},
                      8.0f, zenith) == 0);
    CHECK(render_view(offline, geometry, &sky, (TenonRenderVec3){1.0f, 0.03f, 0.0f},
                      8.0f, horizon) == 0);
    CHECK(render_view(offline, geometry, &sky, (TenonRenderVec3){0.25f, 0.47f, 0.86f},
                      0.3f, toward) == 0);
    CHECK(render_view(offline, geometry, &sky, (TenonRenderVec3){-0.25f, 0.45f, -0.86f},
                      8.0f, away) == 0);
    CHECK(render_view(offline, geometry, &sky, sky.sun_direction, 0.2f, disk) == 0);
    fprintf(stderr, "zenith %g %g %g\n", zenith[0], zenith[1], zenith[2]);
    fprintf(stderr, "horizon %g %g %g\n", horizon[0], horizon[1], horizon[2]);
    fprintf(stderr, "toward %g %g %g away %g %g %g\n", toward[0], toward[1], toward[2],
            away[0], away[1], away[2]);
    fprintf(stderr, "disk %g %g %g\n", disk[0], disk[1], disk[2]);

    CHECK(zenith[0] > 0.0f && horizon[0] > 0.0f);
    CHECK(zenith[2] / zenith[0] > horizon[2] / horizon[0]);
    CHECK(toward[0] > away[0] * 2.5f);
    CHECK(luminance(disk) > luminance(toward) * 30.0f);
    CHECK(disk[0] > 0.0f && isfinite(disk[0]) && isfinite(disk[1]) &&
          isfinite(disk[2]));

    TenonRenderSky rejected = sky;
    rejected.sun_direction = (TenonRenderVec3){0.0f, 0.0f, 0.0f};
    TenonRenderCameraDesc camera = {0};
    camera.struct_size = sizeof(camera);
    camera.target = (TenonRenderVec3){0.0f, 1.0f, 0.0f};
    camera.up = (TenonRenderVec3){0.0f, 0.0f, -1.0f};
    camera.vertical_fov_degrees = 8.0f;
    camera.near_distance = 0.01f;
    camera.far_distance = 100.0f;
    camera.projection = TENON_RENDER_PROJECTION_PERSPECTIVE;
    TenonRenderFrameDesc frame = {0};
    frame.struct_size = sizeof(frame);
    frame.geometry = geometry;
    frame.camera = &camera;
    frame.sky = &rejected;
    frame.max_path_depth = 1;
    TenonRenderImageDesc image_desc = {0};
    image_desc.struct_size = sizeof(image_desc);
    image_desc.extent = (TenonRenderExtent){4, 4};
    image_desc.format = TENON_RENDER_IMAGE_RGBA32_FLOAT;
    image_desc.samples_per_pixel = 1;
    TenonRenderImage* image = tenon_render_image_create(&image_desc);
    CHECK(image != NULL);
    CHECK(tenon_render_offline_render(offline, &frame, image) ==
          TENON_ERROR_INVALID_ARGUMENT);

    tenon_render_image_destroy(image);
    tenon_render_offline_destroy(offline);
    tenon_render_geometry_library_destroy(geometry);
    return 0;
}
