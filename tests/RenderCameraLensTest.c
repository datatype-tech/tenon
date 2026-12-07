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

enum { kWidth = 24, kHeight = 24, kSamples = 16 };

static TenonRenderTransform identity_transform(void) {
    TenonRenderTransform transform = {0};
    transform.rotation.w = 1.0f;
    transform.scale = (TenonRenderVec3){1.0f, 1.0f, 1.0f};
    return transform;
}

static int render_pixels(TenonRenderOffline* offline, TenonRenderFrameDesc* frame,
                         TenonRenderImage* image, float* pixels, size_t bytes) {
    if (tenon_render_offline_render(offline, frame, image) != TENON_OK) {
        fprintf(stderr, "render failed: %s\n", tenon_last_error());
        return 1;
    }
    CHECK(tenon_render_image_get_pixels(image, pixels, bytes) == TENON_OK);
    return 0;
}

static float at(const float* pixels, uint32_t x, uint32_t y, uint32_t channel) {
    return pixels[((size_t)y * kWidth + x) * 4u + channel];
}

static int exposure_matches(const float* base, const float* exposed,
                            size_t floats_per_image, float stops) {
    const float scale = exp2f(stops);
    int above_one = 0;
    float peak = 0.0f;
    for (size_t index = 0; index < floats_per_image; index += 4u) {
        for (uint32_t channel = 0; channel < 3u; ++channel) {
            const float value = base[index + channel];
            const float scaled = exposed[index + channel];
            const float limit = 1.0e-4f * fabsf(value * scale) + 1.0e-4f;
            if (!(fabsf(scaled - value * scale) <= limit)) {
                fprintf(stderr, "exposure mismatch at %zu: %g * %g vs %g\n", index,
                        value, scale, scaled);
                return 1;
            }
            if (value > peak) {
                peak = value;
            }
            if (scaled > 1.0f) {
                above_one = 1;
            }
        }
        if (exposed[index + 3u] != 1.0f || base[index + 3u] != 1.0f) {
            return 1;
        }
    }
    fprintf(stderr, "exposure peak %g scale %g\n", peak, scale);
    /* A linear scale of a bright sample remains above one. */
    return (peak * scale > 1.0f && above_one) ? 0 : 1;
}

int main(void) {
    TenonRenderGeometryLibraryDesc library_desc = {
        sizeof(TenonRenderGeometryLibraryDesc), 1, 1};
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
    CHECK(tenon_render_geometry_library_add_instance(geometry, &instance,
                                                     &instance_index) == TENON_OK);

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

    {
        TenonRenderCameraLensDesc bad = {0};
        bad.struct_size = 4;
        frame.lens = &bad;
        TenonRenderOfflineDesc offline_desc = {0};
        offline_desc.struct_size = sizeof(TenonRenderOfflineDesc);
        offline_desc.path = TENON_RENDER_PATH_CPU_REFERENCE_RAY_TRACING;
        TenonRenderOffline* offline = tenon_render_offline_create(&offline_desc);
        CHECK(offline != NULL);
        TenonRenderImageDesc image_desc = {0};
        image_desc.struct_size = sizeof(TenonRenderImageDesc);
        image_desc.extent = (TenonRenderExtent){kWidth, kHeight};
        image_desc.format = TENON_RENDER_IMAGE_RGBA32_FLOAT;
        image_desc.samples_per_pixel = 1;
        image_desc.aov_flags = TENON_RENDER_AOV_LINEAR_DEPTH;
        TenonRenderImage* image = tenon_render_image_create(&image_desc);
        CHECK(image != NULL);
        CHECK(tenon_render_offline_render(offline, &frame, image) ==
              TENON_ERROR_INVALID_ARGUMENT);
        CHECK(tenon_last_error() != NULL && tenon_last_error()[0] != '\0');
        bad.struct_size = sizeof(bad);
        bad.aperture_radius = -0.2f;
        CHECK(tenon_render_offline_render(offline, &frame, image) ==
              TENON_ERROR_INVALID_ARGUMENT);
        bad.aperture_radius = 0.2f;
        bad.focus_distance = 0.0f;
        CHECK(tenon_render_offline_render(offline, &frame, image) ==
              TENON_ERROR_INVALID_ARGUMENT);
        bad.aperture_radius = 0.0f;
        bad.exposure_ev = 80.0f;
        CHECK(tenon_render_offline_render(offline, &frame, image) ==
              TENON_ERROR_INVALID_ARGUMENT);
        frame.lens = NULL;
        tenon_render_image_destroy(image);
        tenon_render_offline_destroy(offline);
    }

    TenonRenderOfflineDesc offline_desc = {0};
    offline_desc.struct_size = sizeof(TenonRenderOfflineDesc);
    offline_desc.path = TENON_RENDER_PATH_CPU_REFERENCE_RAY_TRACING;
    offline_desc.worker_count = 1;
    TenonRenderOffline* offline = tenon_render_offline_create(&offline_desc);
    CHECK(offline != NULL);
    TenonRenderImageDesc image_desc = {0};
    image_desc.struct_size = sizeof(TenonRenderImageDesc);
    image_desc.extent = (TenonRenderExtent){kWidth, kHeight};
    image_desc.format = TENON_RENDER_IMAGE_RGBA32_FLOAT;
    image_desc.samples_per_pixel = kSamples;
    image_desc.aov_flags = TENON_RENDER_AOV_LINEAR_DEPTH;
    TenonRenderImage* image = tenon_render_image_create(&image_desc);
    CHECK(image != NULL);

    float baseline[kWidth * kHeight * 4];
    float other[kWidth * kHeight * 4];
    const size_t bytes = sizeof(baseline);
    CHECK(render_pixels(offline, &frame, image, baseline, bytes) == 0);

    TenonRenderCameraLensDesc lens = {0};
    lens.struct_size = sizeof(lens);
    lens.focus_distance = 2.0f;
    frame.lens = &lens;
    CHECK(render_pixels(offline, &frame, image, other, bytes) == 0);
    CHECK(memcmp(baseline, other, bytes) == 0);

    lens.exposure_ev = 2.0f;
    CHECK(render_pixels(offline, &frame, image, other, bytes) == 0);
    CHECK(exposure_matches(baseline, other, kWidth * kHeight * 4u, 2.0f) == 0);
    fprintf(
        stderr, "center rgb pinhole %g %g %g, +2 EV %g %g %g\n",
        at(baseline, kWidth / 2, kHeight / 2, 0),
        at(baseline, kWidth / 2, kHeight / 2, 1),
        at(baseline, kWidth / 2, kHeight / 2, 2), at(other, kWidth / 2, kHeight / 2, 0),
        at(other, kWidth / 2, kHeight / 2, 1), at(other, kWidth / 2, kHeight / 2, 2));

    lens.exposure_ev = 0.0f;
    TenonRenderAovView depth = {0};
    depth.struct_size = sizeof(depth);
    CHECK(tenon_render_image_get_aov(image, TENON_RENDER_AOV_LINEAR_DEPTH, &depth) ==
          TENON_OK);
    CHECK(depth.channel_count == 1);
    const size_t center = (size_t)(kHeight / 2) * kWidth + (kWidth / 2);
    const float focus = depth.pixels[center];
    fprintf(stderr, "center linear depth %g\n", focus);
    CHECK(focus > 0.5f && focus < 8.0f);

    lens.aperture_radius = 0.2f;
    lens.focus_distance = focus;
    CHECK(render_pixels(offline, &frame, image, other, bytes) == 0);
    const float sharp_red = at(other, kWidth / 2, kHeight / 2, 0);
    const float pinhole_red = at(baseline, kWidth / 2, kHeight / 2, 0);
    CHECK(pinhole_red > 0.05f);
    CHECK(sharp_red > pinhole_red * 0.5f);

    lens.focus_distance = focus * 0.08f;
    float defocus[kWidth * kHeight * 4];
    CHECK(render_pixels(offline, &frame, image, defocus, bytes) == 0);
    const float soft_red = at(defocus, kWidth / 2, kHeight / 2, 0);
    fprintf(stderr, "center red pinhole %g focused %g defocused %g\n", pinhole_red,
            sharp_red, soft_red);
    CHECK(sharp_red > soft_red);
    CHECK(soft_red < pinhole_red * 0.75f);
    CHECK(soft_red + at(defocus, kWidth / 2, kHeight / 2, 1) +
              at(defocus, kWidth / 2, kHeight / 2, 2) >
          0.0f);

    tenon_render_image_destroy(image);
    tenon_render_offline_destroy(offline);
    tenon_render_geometry_library_destroy(geometry);
    return 0;
}
