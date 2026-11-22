#include "tests/VulkanOfflineTestSupport.h"

#include <cstring>
#include <string>
#include <vector>

#include "render/RenderMath.h"
#include "render/VulkanOfflineTransform.h"

using namespace offline_test;
using tenon::render::VulkanOfflineRenderer;
using tenon::render::VulkanOfflineSceneDesc;
using tenon::render::VulkanOfflineStatus;

namespace {

int testTransformMatrix()
{
    TenonRenderTransform value{};
    value.position = {1.0f, -2.0f, 0.5f};
    value.rotation = {1.0f, 2.0f, 3.0f, 4.0f};
    value.scale = {2.0f, 0.5f, 1.5f};
    float matrix[3][4]{};
    CHECK(tenon::render::buildOfflineInstanceMatrix(value, matrix));
    const TenonRenderVec3 points[3] = {{-1.0f, 2.0f, 0.5f},
                                       {0.0f, 0.0f, 0.0f},
                                       {3.0f, -2.0f, 1.0f}};
    for (const TenonRenderVec3 point : points) {
        const TenonRenderVec3 expected =
            tenon::render::transformPoint(point, value);
        const float actual[3] = {
            matrix[0][0] * point.x + matrix[0][1] * point.y +
                matrix[0][2] * point.z + matrix[0][3],
            matrix[1][0] * point.x + matrix[1][1] * point.y +
                matrix[1][2] * point.z + matrix[1][3],
            matrix[2][0] * point.x + matrix[2][1] * point.y +
                matrix[2][2] * point.z + matrix[2][3]};
        CHECK(near(actual[0], expected.x, 1.0e-4f));
        CHECK(near(actual[1], expected.y, 1.0e-4f));
        CHECK(near(actual[2], expected.z, 1.0e-4f));
    }
    return 0;
}

int testMainScene(VulkanOfflineRenderer& renderer)
{
    Library library = createLibrary(4, 4);
    CHECK(library != nullptr);
    const uint32_t cube =
        addPrimitive(*library, TENON_RENDER_PRIMITIVE_CUBE, 1.0f);
    const uint32_t plane =
        addPrimitive(*library, TENON_RENDER_PRIMITIVE_PLANE, 12.0f);
    CHECK(cube != UINT32_MAX && plane != UINT32_MAX);
    TenonRenderTransform cube_transform =
        transform(0.0f, 0.25f, 0.0f, 0.5f, 0.5f, 0.5f);
    cube_transform.rotation = {0.0f, 0.198669f, 0.0f, 0.980067f};
    CHECK(addInstance(*library, cube, cube_transform, {0.8f, 0.2f, 0.1f}, 1) ==
          0);
    CHECK(addInstance(*library, plane,
                      transform(0.0f, 0.0f, 0.0f, 1.0f, 1.0f, 1.0f),
                      {0.15f, 0.7f, 0.2f}, 1) == 1);
    CHECK(addInstance(*library, cube,
                      transform(10.0f, 10.0f, 0.0f, 1.0f, 1.0f, 1.0f),
                      {0.9f, 0.9f, 0.9f}, 0) == 2);

    const TenonRenderCameraDesc camera = mainCamera();
    const VulkanOfflineLight light = directionalLight(
        {-0.4f, -1.0f, -0.3f}, {3.0f, 3.0f, 3.0f});
    VulkanOfflineSceneDesc scene{};
    scene.geometry = library.get();
    scene.camera = &camera;
    scene.lights = &light;
    scene.light_count = 1;
    scene.environment = {kEnv[0], kEnv[1], kEnv[2]};
    scene.random_seed = 7;

    TenonRenderImageDesc image = imageDesc(96, 64, 1);
    std::vector<float> pixels;
    std::string error;
    CHECK(renderer.render(scene, image, pixels, error) ==
          VulkanOfflineStatus::Ok);
    CHECK(pixels.size() == 96u * 64u * 4u);
    const uint32_t width = 96;
    const float center_red = pixel(pixels, width, 48, 32, 0);
    const float center_green = pixel(pixels, width, 48, 32, 1);
    const float bottom_green = pixel(pixels, width, 48, 61, 1);
    const float bottom_red = pixel(pixels, width, 48, 61, 0);
    const float top_green = pixel(pixels, width, 48, 2, 1);
    std::printf(
        "main: center r=%.4f g=%.4f | bottom r=%.4f g=%.4f | top g=%.4f\n",
        center_red, center_green, bottom_red, bottom_green, top_green);
    CHECK(near(pixel(pixels, width, 48, 32, 3), 1.0f, 1.0e-6f));
    CHECK(center_red > 0.03f && center_red > center_green * 1.5f);
    CHECK(bottom_green > 0.03f && bottom_green > bottom_red * 1.5f);
    CHECK(near(top_green, kEnv[1], 0.01f));

    std::vector<float> repeated;
    CHECK(renderer.render(scene, image, repeated, error) ==
          VulkanOfflineStatus::Ok);
    CHECK(repeated == pixels);

    image.samples_per_pixel = 4;
    std::vector<float> multi;
    CHECK(renderer.render(scene, image, multi, error) ==
          VulkanOfflineStatus::Ok);
    std::vector<float> multi_again;
    CHECK(renderer.render(scene, image, multi_again, error) ==
          VulkanOfflineStatus::Ok);
    CHECK(multi == multi_again);
    CHECK(near(pixel(multi, width, 48, 32, 0), center_red, 0.15f));
    double difference = 0.0;
    for (size_t index = 0; index < pixels.size(); ++index) {
        difference += std::fabs(pixels[index] - multi[index]);
    }
    const double mean_difference = difference / pixels.size();
    std::printf("multisample: center r=%.4f, mean abs diff=%.5f\n",
                pixel(multi, width, 48, 32, 0), mean_difference);
    CHECK(mean_difference < 0.1);

    VulkanOfflineSceneDesc dark_scene = scene;
    dark_scene.light_count = 0;
    dark_scene.lights = nullptr;
    dark_scene.environment = {0.0f, 0.0f, 0.0f};
    image.samples_per_pixel = 1;
    std::vector<float> dark;
    CHECK(renderer.render(dark_scene, image, dark, error) ==
          VulkanOfflineStatus::Ok);
    CHECK(near(pixel(dark, width, 48, 32, 0), 0.0f, 1.0e-6f));
    CHECK(near(pixel(dark, width, 48, 2, 1), 0.0f, 1.0e-6f));

    const VulkanOfflineLight lights[2] = {
        light, directionalLight({0.3f, -1.0f, -0.5f},
                                {1.0f, 1.0f, 1.0f})};
    VulkanOfflineSceneDesc two_lights = scene;
    two_lights.lights = lights;
    two_lights.light_count = 2;
    std::vector<float> two_light_pixels;
    CHECK(renderer.render(two_lights, image, two_light_pixels, error) ==
          VulkanOfflineStatus::Ok);
    const float two_light_red = pixel(two_light_pixels, width, 48, 32, 0);
    std::printf("two lights: center r=%.4f\n", two_light_red);
    CHECK(two_light_red > center_red + 0.02f);

    TenonRenderImageDesc bad_image = image;
    bad_image.output_extent = {48, 32};
    CHECK(renderer.render(scene, bad_image, pixels, error) ==
          VulkanOfflineStatus::Ok);
    CHECK(pixels.size() ==
          static_cast<size_t>(image.extent.width) * image.extent.height * 4u);
    bad_image = image;
    bad_image.aov_flags = TENON_RENDER_AOV_NORMALS;
    tenon::render::FrameAovs aovs;
    CHECK(renderer.render(scene, bad_image, pixels, error, &aovs) ==
          VulkanOfflineStatus::Ok);
    CHECK(aovs.normals.size() ==
          static_cast<size_t>(bad_image.extent.width) *
              bad_image.extent.height * 3u);
    bad_image = image;
    bad_image.samples_per_pixel = 0;
    CHECK(renderer.render(scene, bad_image, pixels, error) ==
          VulkanOfflineStatus::InvalidArgument);
    TenonRenderCameraDesc bad_camera = camera;
    bad_camera.target = bad_camera.position;
    VulkanOfflineSceneDesc bad_scene = scene;
    bad_scene.camera = &bad_camera;
    CHECK(renderer.render(bad_scene, image, pixels, error) ==
          VulkanOfflineStatus::InvalidArgument);
    bad_scene = scene;
    bad_scene.geometry = nullptr;
    CHECK(renderer.render(bad_scene, image, pixels, error) ==
          VulkanOfflineStatus::InvalidArgument);
    const VulkanOfflineLight bad_light = directionalLight(
        {0.0f, 0.0f, 0.0f}, {1.0f, 1.0f, 1.0f});
    bad_scene = scene;
    bad_scene.lights = &bad_light;
    CHECK(renderer.render(bad_scene, image, pixels, error) ==
          VulkanOfflineStatus::InvalidArgument);

    std::vector<float> stress;
    CHECK(renderer.render(scene, imageDesc(4, 4, 4096), stress, error) ==
          VulkanOfflineStatus::Ok);
    CHECK(stress.size() == 4u * 4u * 4u);
    CHECK(near(pixel(stress, 4, 2, 2, 3), 1.0f, 1.0e-6f));
    TenonRenderImageDesc too_many = image;
    too_many.samples_per_pixel = 4097;
    CHECK(renderer.render(scene, too_many, pixels, error) ==
          VulkanOfflineStatus::InvalidArgument);

    Library hidden = createLibrary(1, 1);
    CHECK(hidden != nullptr);
    const uint32_t hidden_mesh =
        addPrimitive(*hidden, TENON_RENDER_PRIMITIVE_CUBE, 1.0f);
    CHECK(hidden_mesh != UINT32_MAX);
    CHECK(addInstance(*hidden, hidden_mesh,
                      transform(0.0f, 0.0f, 0.0f, 1.0f, 1.0f, 1.0f),
                      {0.8f, 0.2f, 0.1f}, 0) == 0);
    bad_scene = scene;
    bad_scene.geometry = hidden.get();
    CHECK(renderer.render(bad_scene, image, pixels, error) ==
          VulkanOfflineStatus::InvalidArgument);
    CHECK(error.find("no visible") != std::string::npos);
    return 0;
}

} // namespace

int main()
{
    if (testTransformMatrix() != 0) {
        return 1;
    }
    VulkanOfflineRenderer renderer;
    std::string error;
    if (!renderer.initialize(false, error)) {
        if (error.rfind("headless Vulkan ray tracing is unavailable", 0) == 0) {
            std::fprintf(stderr, "SKIP: %s\n", error.c_str());
            return 77;
        }
        std::fprintf(stderr, "initialize failed: %s\n", error.c_str());
        return 1;
    }
    std::printf("device: %s (features=0x%x)\n", renderer.deviceName(),
                renderer.featureFlags());
    CHECK((renderer.featureFlags() & TENON_RENDER_FEATURE_RAY_TRACED_SHADOWS) !=
          0);
    CHECK(std::strlen(renderer.deviceName()) > 0);
    CHECK(testMainScene(renderer) == 0);
    CHECK(runVulkanOfflineShadowTest(renderer) == 0);
    CHECK(runVulkanOfflineOrthographicTest(renderer) == 0);
    std::printf("vulkan offline render test passed\n");
    return 0;
}
