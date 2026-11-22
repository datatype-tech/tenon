#include "tests/VulkanOfflineTestSupport.h"

#include <string>
#include <vector>

using namespace offline_test;
using tenon::render::VulkanOfflineRenderer;
using tenon::render::VulkanOfflineSceneDesc;
using tenon::render::VulkanOfflineStatus;

int runVulkanOfflineShadowTest(VulkanOfflineRenderer& renderer)
{
    Library base = createLibrary(2, 2);
    Library occluder = createLibrary(2, 2);
    CHECK(base != nullptr && occluder != nullptr);
    const uint32_t base_plane =
        addPrimitive(*base, TENON_RENDER_PRIMITIVE_PLANE, 8.0f);
    const uint32_t shadow_plane =
        addPrimitive(*occluder, TENON_RENDER_PRIMITIVE_PLANE, 8.0f);
    const uint32_t shadow_cube =
        addPrimitive(*occluder, TENON_RENDER_PRIMITIVE_CUBE, 0.6f);
    CHECK(base_plane != UINT32_MAX && shadow_plane != UINT32_MAX &&
          shadow_cube != UINT32_MAX);
    const TenonRenderTransform ground =
        transform(0.0f, 0.0f, 0.0f, 1.0f, 1.0f, 1.0f);
    CHECK(addInstance(*base, base_plane, ground, {0.7f, 0.7f, 0.7f}, 1) == 0);
    CHECK(addInstance(*occluder, shadow_plane, ground,
                      {0.7f, 0.7f, 0.7f}, 1) == 0);
    CHECK(addInstance(*occluder, shadow_cube,
                      transform(0.0f, 0.8f, 0.0f, 1.0f, 1.0f, 1.0f),
                      {0.7f, 0.7f, 0.7f}, 1) == 1);

    TenonRenderCameraDesc camera{};
    camera.struct_size = sizeof(TenonRenderCameraDesc);
    camera.position = {0.0f, 4.0f, 0.001f};
    camera.target = {0.0f, 0.0f, 0.0f};
    camera.up = {0.0f, 0.0f, -1.0f};
    camera.vertical_fov_degrees = 50.0f;
    camera.near_distance = 0.01f;
    camera.far_distance = 100.0f;
    camera.projection = TENON_RENDER_PROJECTION_PERSPECTIVE;
    const VulkanOfflineLight light = directionalLight(
        {-0.6f, -1.0f, -0.3f}, {2.0f, 2.0f, 2.0f});
    VulkanOfflineSceneDesc scene{};
    scene.camera = &camera;
    scene.lights = &light;
    scene.light_count = 1;
    scene.environment = {0.0f, 0.0f, 0.0f};
    scene.random_seed = 11;

    const TenonRenderImageDesc image = imageDesc(64, 64, 1);
    std::vector<float> base_pixels;
    std::vector<float> shadow_pixels;
    std::string error;
    scene.geometry = base.get();
    CHECK(renderer.render(scene, image, base_pixels, error) ==
          VulkanOfflineStatus::Ok);
    scene.geometry = occluder.get();
    CHECK(renderer.render(scene, image, shadow_pixels, error) ==
          VulkanOfflineStatus::Ok);
    uint32_t darkened = 0;
    uint32_t lit = 0;
    for (uint32_t y = 0; y < 64; ++y) {
        for (uint32_t x = 0; x < 64; ++x) {
            const float base_green = pixel(base_pixels, 64, x, y, 1);
            const float shadow_green = pixel(shadow_pixels, 64, x, y, 1);
            if (base_green > 0.1f) {
                ++lit;
                if (shadow_green < 0.005f) {
                    ++darkened;
                }
            }
        }
    }
    std::printf("shadows: lit=%u darkened=%u\n", lit, darkened);
    CHECK(lit > 100);
    CHECK(darkened > 20);

    VulkanOfflineLight soft_light = light;
    soft_light.angular_radius = 0.06f;
    scene.lights = &soft_light;
    std::vector<float> soft_pixels;
    CHECK(renderer.render(scene, image, soft_pixels, error) ==
          VulkanOfflineStatus::Ok);
    uint32_t penumbra = 0;
    for (uint32_t y = 0; y < 64; ++y) {
        for (uint32_t x = 0; x < 64; ++x) {
            const float base_green = pixel(base_pixels, 64, x, y, 1);
            const float soft_green = pixel(soft_pixels, 64, x, y, 1);
            if (base_green > 0.1f && soft_green > 0.01f &&
                soft_green < base_green * 0.85f) {
                ++penumbra;
            }
        }
    }
    std::printf("soft shadows: penumbra pixels=%u\n", penumbra);
    CHECK(penumbra > 5);
    CHECK(soft_pixels != shadow_pixels);
    return 0;
}

int runVulkanOfflineOrthographicTest(VulkanOfflineRenderer& renderer)
{
    Library library = createLibrary(1, 1);
    CHECK(library != nullptr);
    const uint32_t plane =
        addPrimitive(*library, TENON_RENDER_PRIMITIVE_PLANE, 3.0f);
    CHECK(plane != UINT32_MAX);
    CHECK(addInstance(*library, plane,
                      transform(0.0f, 0.0f, 0.0f, 1.0f, 1.0f, 1.0f),
                      {0.15f, 0.7f, 0.2f}, 1) == 0);
    TenonRenderCameraDesc camera = mainCamera();
    camera.position = {0.0f, 2.5f, 3.0f};
    camera.projection = TENON_RENDER_PROJECTION_ORTHOGRAPHIC;
    camera.orthographic_height = 2.0f;
    const VulkanOfflineLight light = directionalLight(
        {-0.4f, -1.0f, -0.3f}, {3.0f, 3.0f, 3.0f});
    VulkanOfflineSceneDesc scene{};
    scene.geometry = library.get();
    scene.camera = &camera;
    scene.lights = &light;
    scene.light_count = 1;
    scene.environment = {kEnv[0], kEnv[1], kEnv[2]};
    scene.random_seed = 3;
    std::vector<float> pixels;
    std::string error;
    CHECK(renderer.render(scene, imageDesc(48, 32, 1), pixels, error) ==
          VulkanOfflineStatus::Ok);
    const float top_green = pixel(pixels, 48, 24, 1, 1);
    const float bottom_green = pixel(pixels, 48, 24, 30, 1);
    std::printf("ortho: top g=%.4f bottom g=%.4f\n", top_green, bottom_green);
    CHECK(near(top_green, kEnv[1], 0.01f));
    CHECK(bottom_green > 0.03f);
    return 0;
}
