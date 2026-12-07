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

static TenonRenderTransform place(float x, float y, float z, float scale)
{
    TenonRenderTransform value = {0};
    value.position = (TenonRenderVec3){x, y, z};
    value.rotation.w = 1.0f;
    value.scale = (TenonRenderVec3){scale, scale, scale};
    return value;
}

static uint32_t add_material(TenonRenderMaterialLibrary* library,
                             TenonRenderVec3 color, TenonRenderVec3 emissive,
                             float metallic, float roughness,
                             float transmission)
{
    TenonRenderMaterialDesc desc = {0};
    desc.struct_size = sizeof(TenonRenderMaterialDesc);
    desc.base_color = color;
    desc.emissive = emissive;
    desc.metallic = metallic;
    desc.roughness = roughness;
    desc.ior = 1.5f;
    desc.transmission = transmission;
    uint32_t index = UINT32_MAX;
    if (tenon_render_material_library_add(library, &desc, &index) != TENON_OK) {
        fprintf(stderr, "material: %s\n", tenon_last_error());
    }
    return index;
}

static void add_instance(TenonRenderGeometryLibrary* geometry, uint32_t mesh,
                         TenonRenderTransform transform, uint32_t material,
                         TenonRenderVec3 base_color)
{
    TenonRenderInstanceDesc desc = {0};
    desc.struct_size = sizeof(TenonRenderInstanceDesc);
    desc.transform = transform;
    desc.mesh_index = mesh;
    desc.visibility_mask = 1;
    desc.base_color = base_color;
    desc.material_index = material;
    uint32_t index = 0;
    if (tenon_render_geometry_library_add_instance(geometry, &desc, &index) !=
        TENON_OK) {
        fprintf(stderr, "instance: %s\n", tenon_last_error());
    }
}

static int render_scene(TenonRenderOffline* offline,
                        TenonRenderFrameDesc* frame,
                        TenonRenderImage* image, unsigned char* pixels,
                        size_t bytes)
{
    if (tenon_render_offline_render(offline, frame, image) != TENON_OK) {
        fprintf(stderr, "render: %s\n", tenon_last_error());
        return 1;
    }
    if (tenon_render_image_get_pixels(image, pixels, bytes) != TENON_OK) {
        fprintf(stderr, "pixels: %s\n", tenon_last_error());
        return 1;
    }
    return 0;
}

int main(void)
{
    TenonRenderGeometryLibraryDesc geometry_desc = {
        sizeof(TenonRenderGeometryLibraryDesc), 4, 4};
    TenonRenderMaterialLibraryDesc material_desc = {
        sizeof(TenonRenderMaterialLibraryDesc), 4};
    TenonRenderGeometryLibrary* geometry =
        tenon_render_geometry_library_create(&geometry_desc);
    TenonRenderMaterialLibrary* materials =
        tenon_render_material_library_create(&material_desc);
    CHECK(geometry != NULL && materials != NULL);
    uint32_t plane = 0;
    uint32_t sphere = 0;
    uint32_t cube = 0;
    CHECK(tenon_render_geometry_library_add_primitive(
              geometry, TENON_RENDER_PRIMITIVE_PLANE, 20.0f, &plane) == TENON_OK);
    CHECK(tenon_render_geometry_library_add_primitive(
              geometry, TENON_RENDER_PRIMITIVE_SPHERE, 2.0f, &sphere) ==
          TENON_OK);
    CHECK(tenon_render_geometry_library_add_primitive(
              geometry, TENON_RENDER_PRIMITIVE_CUBE, 0.8f, &cube) == TENON_OK);

    const uint32_t ground = add_material(
        materials, (TenonRenderVec3){0.18f, 0.19f, 0.2f},
        (TenonRenderVec3){0.0f, 0.0f, 0.0f}, 0.0f, 0.55f, 0.0f);
    const uint32_t gold = add_material(
        materials, (TenonRenderVec3){0.95f, 0.62f, 0.18f},
        (TenonRenderVec3){0.0f, 0.0f, 0.0f}, 1.0f, 0.16f, 0.0f);
    const uint32_t emissive = add_material(
        materials, (TenonRenderVec3){0.1f, 0.1f, 0.1f},
        (TenonRenderVec3){4.0f, 0.8f, 0.25f}, 0.0f, 0.4f, 0.0f);
    const uint32_t glass = add_material(
        materials, (TenonRenderVec3){0.72f, 0.89f, 0.92f},
        (TenonRenderVec3){0.0f, 0.0f, 0.0f}, 0.0f, 0.11f, 0.92f);
    CHECK(ground != UINT32_MAX && gold != UINT32_MAX && emissive != UINT32_MAX &&
          glass != UINT32_MAX);

    add_instance(geometry, plane, place(0.0f, 0.0f, 0.0f, 1.0f), ground,
                 (TenonRenderVec3){0.18f, 0.19f, 0.2f});
    add_instance(geometry, sphere, place(0.0f, 1.0f, 0.0f, 1.0f), gold,
                 (TenonRenderVec3){0.95f, 0.62f, 0.18f});
    add_instance(geometry, cube, place(-1.9f, 0.4f, 1.2f, 1.0f), emissive,
                 (TenonRenderVec3){0.1f, 0.1f, 0.1f});
    add_instance(geometry, sphere, place(2.5f, 1.0f, 0.1f, 0.7f), glass,
                 (TenonRenderVec3){0.72f, 0.89f, 0.92f});
    CHECK(tenon_render_geometry_library_set_instance_visibility(
              geometry, 3, 0) == TENON_OK);

    TenonRenderCameraDesc camera = {0};
    camera.struct_size = sizeof(TenonRenderCameraDesc);
    camera.position = (TenonRenderVec3){0.0f, 1.4f, 5.2f};
    camera.target = (TenonRenderVec3){0.0f, 0.85f, 0.0f};
    camera.up = (TenonRenderVec3){0.0f, 1.0f, 0.0f};
    camera.vertical_fov_degrees = 45.0f;
    camera.near_distance = 0.01f;
    camera.far_distance = 100.0f;
    camera.orthographic_height = 2.0f;
    camera.projection = TENON_RENDER_PROJECTION_PERSPECTIVE;

    TenonRenderSky sky = {0};
    sky.struct_size = sizeof(TenonRenderSky);
    sky.mode = TENON_RENDER_SKY_GRADIENT;
    sky.zenith_color = (TenonRenderVec3){0.045f, 0.09f, 0.22f};
    sky.horizon_color = (TenonRenderVec3){0.48f, 0.56f, 0.68f};
    sky.ground_color = (TenonRenderVec3){0.035f, 0.035f, 0.04f};
    sky.sun_direction = (TenonRenderVec3){0.35f, 0.8f, 0.3f};
    sky.sun_color = (TenonRenderVec3){1.0f, 0.82f, 0.6f};
    sky.sun_intensity = 3.0f;
    sky.sun_angular_radius_degrees = 1.2f;
    sky.horizon_exponent = 2.4f;

    TenonRenderLight lights[3] = {0};
    lights[0].struct_size = sizeof(TenonRenderLight);
    lights[0].type = TENON_RENDER_LIGHT_DIRECTIONAL;
    lights[0].direction = (TenonRenderVec3){-0.35f, -0.8f, -0.3f};
    lights[0].color = (TenonRenderVec3){1.0f, 0.78f, 0.55f};
    lights[0].intensity = 4.0f;
    lights[0].angular_radius_degrees = 1.5f;
    lights[1].struct_size = sizeof(TenonRenderLight);
    lights[1].type = TENON_RENDER_LIGHT_POINT;
    lights[1].position = (TenonRenderVec3){-3.2f, 2.0f, 2.6f};
    lights[1].color = (TenonRenderVec3){0.2f, 0.62f, 1.0f};
    lights[1].intensity = 5.0f;
    lights[1].range = 14.0f;
    lights[1].shadow_flags = TENON_RENDER_LIGHT_SHADOW_DISABLED;
    lights[2].struct_size = sizeof(TenonRenderLight);
    lights[2].type = TENON_RENDER_LIGHT_SPOT;
    lights[2].position = (TenonRenderVec3){3.2f, 2.4f, 2.2f};
    lights[2].direction = (TenonRenderVec3){-0.5f, -0.8f, -0.4f};
    lights[2].color = (TenonRenderVec3){1.0f, 0.35f, 0.12f};
    lights[2].intensity = 6.0f;
    lights[2].range = 12.0f;
    lights[2].inner_cone_degrees = 18.0f;
    lights[2].outer_cone_degrees = 60.0f;

    TenonRenderFrameDesc frame = {0};
    frame.struct_size = sizeof(TenonRenderFrameDesc);
    frame.geometry = geometry;
    frame.materials = materials;
    frame.camera = &camera;
    frame.lights = lights;
    frame.light_count = 3;
    frame.environment = (TenonRenderVec3){0.02f, 0.03f, 0.05f};
    frame.sky = &sky;
    frame.random_seed = 2026;
    frame.max_path_depth = 4;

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
    TenonRenderOffline* offline = tenon_render_offline_create(&offline_desc);
    if (offline == NULL) {
        fprintf(stderr, "skip: %s\n", tenon_last_error());
        tenon_render_image_destroy(image);
        tenon_render_material_library_destroy(materials);
        tenon_render_geometry_library_destroy(geometry);
        return 77;
    }

    unsigned char pixels[96 * 64 * 4];
    CHECK(render_scene(offline, &frame, image, pixels, sizeof(pixels)) == 0);
    const size_t sky_pixel = (2u * 96u + 48u) * 4u;
    const size_t metal_pixel = (34u * 96u + 48u) * 4u;
    const size_t ground_pixel = (60u * 96u + 48u) * 4u;
    printf("pbr sky=(%u %u %u) metal=(%u %u %u) ground=(%u %u %u)\n",
           pixels[sky_pixel], pixels[sky_pixel + 1], pixels[sky_pixel + 2],
           pixels[metal_pixel], pixels[metal_pixel + 1],
           pixels[metal_pixel + 2], pixels[ground_pixel],
           pixels[ground_pixel + 1], pixels[ground_pixel + 2]);
    CHECK(pixels[sky_pixel + 2] > 20);
    CHECK(pixels[sky_pixel + 2] > pixels[sky_pixel]);
    CHECK(pixels[metal_pixel] > 40);
    CHECK(pixels[metal_pixel] > pixels[metal_pixel + 2]);
    CHECK(pixels[ground_pixel] > 10);

    unsigned emissive_pixels = 0;
    unsigned max_red = 0;
    for (uint32_t y = 2; y < 62; ++y) {
        for (uint32_t x = 2; x < 94; ++x) {
            const size_t index = ((size_t)y * 96u + x) * 4u;
            if (pixels[index] > max_red) {
                max_red = pixels[index];
            }
            if (pixels[index] > 180 && pixels[index] > pixels[index + 1] + 30 &&
                pixels[index] > pixels[index + 2] + 40) {
                ++emissive_pixels;
            }
        }
    }
    printf("pbr emissive pixels=%u max red=%u\n", emissive_pixels, max_red);
    CHECK(emissive_pixels > 10);

    TenonRenderFrameDesc single = frame;
    single.light_count = 1;
    unsigned char single_pixels[96 * 64 * 4];
    CHECK(render_scene(offline, &single, image, single_pixels,
                       sizeof(single_pixels)) == 0);
    unsigned changed = 0;
    for (size_t index = 0; index < sizeof(pixels); ++index) {
        const int difference = (int)pixels[index] - (int)single_pixels[index];
        if (difference > 2 || difference < -2) {
            ++changed;
        }
    }
    printf("pbr multi-light changed bytes=%u\n", changed);
    CHECK(changed > 100);

    CHECK(tenon_render_geometry_library_set_instance_visibility(
              geometry, 3, 1) == TENON_OK);
    unsigned char glass_pixels[96 * 64 * 4];
    CHECK(render_scene(offline, &frame, image, glass_pixels,
                       sizeof(glass_pixels)) == 0);
    unsigned glass_changed = 0;
    for (size_t index = 0; index < sizeof(pixels); ++index) {
        if (pixels[index] != glass_pixels[index]) {
            ++glass_changed;
        }
    }
    printf("pbr transmission changed bytes=%u\n", glass_changed);
    CHECK(glass_changed > 100);

    TenonRenderSky physical = sky;
    physical.mode = TENON_RENDER_SKY_PHYSICAL;
    frame.sky = &physical;
    unsigned char physical_pixels[96 * 64 * 4];
    CHECK(render_scene(offline, &frame, image, physical_pixels,
                       sizeof(physical_pixels)) == 0);
    unsigned sky_changed = 0;
    for (size_t index = 0; index < sizeof(physical_pixels); ++index) {
        if (glass_pixels[index] != physical_pixels[index]) {
            ++sky_changed;
        }
    }
    printf("pbr physical sky changed bytes=%u\n", sky_changed);
    CHECK(sky_changed > 100);
    frame.sky = &sky;
    frame.materials = NULL;
    CHECK(tenon_render_offline_render(offline, &frame, image) ==
          TENON_ERROR_INVALID_ARGUMENT);
    frame.materials = materials;

    TenonRenderFeatureSet features = {0};
    features.struct_size = sizeof(TenonRenderFeatureSet);
    CHECK(tenon_render_offline_get_features(offline, &features) == TENON_OK);
    CHECK((features.flags & TENON_RENDER_FEATURE_RAY_TRACED_SHADOWS) != 0);
    printf("pbr device=%s\n", features.device_name);

    tenon_render_offline_destroy(offline);
    tenon_render_image_destroy(image);
    tenon_render_material_library_destroy(materials);
    tenon_render_geometry_library_destroy(geometry);
    printf("GPU PBR test passed\n");
    return 0;
}
