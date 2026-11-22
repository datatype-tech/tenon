#include "scene/SceneRenderBridge.h"
#include "tenon/TenonEngine.h"
#include "tenon/render/RenderImage.h"
#include "tenon/render/RenderPipeline.h"

#include <cmath>
#include <cstdio>
#include <cstring>

#define CHECK(condition)                                                       \
    do {                                                                       \
        if (!(condition)) {                                                    \
            std::fprintf(stderr, "check failed at line %d: %s\n", __LINE__,   \
                         #condition);                                          \
            return 1;                                                          \
        }                                                                      \
    } while (0)

int main()
{
    using namespace tenon::scene;
    SceneWorld world;
    const Entity root = world.createEntity();
    CHECK(world.isAlive(root));
    CHECK(world.addTransform(root, {0.0f, 0.0f, 0.0f}, {}, {1.0f, 1.0f, 1.0f}));
    const Entity child = world.createEntity();
    CHECK(world.addTransform(child, {0.0f, 0.0f, 1.0f}, {}, {1.0f, 1.0f, 1.0f}));
    CHECK(world.setParent(child, root));
    CHECK(world.addMeshRenderer(child, MeshRenderer{7, 0, 1}));

    TenonRenderGeometryLibraryDesc libraryDesc{
        sizeof(TenonRenderGeometryLibraryDesc), 2, 4};
    TenonRenderGeometryLibrary* geometry =
        tenon_render_geometry_library_create(&libraryDesc);
    CHECK(geometry != nullptr);
    uint32_t cube = 0;
    CHECK(tenon_render_geometry_library_add_primitive(
              geometry, TENON_RENDER_PRIMITIVE_CUBE, 1.0f, &cube) == TENON_OK);

    SceneRenderInstances instances;
    std::string error;
    const std::vector<SceneMeshBinding> bindings{{7, cube,
                                                  TENON_RENDER_INVALID_MATERIAL}};
    CHECK(instances.sync(world, bindings, geometry, error));
    CHECK(instances.activeCount() == 1);

    TenonRenderCameraDesc camera{};
    camera.struct_size = sizeof(camera);
    camera.position = {0.0f, 0.0f, 3.5f};
    camera.target = {0.0f, 0.0f, 0.0f};
    camera.up = {0.0f, 1.0f, 0.0f};
    camera.vertical_fov_degrees = 45.0f;
    camera.near_distance = 0.01f;
    camera.far_distance = 100.0f;
    camera.orthographic_height = 2.0f;
    camera.projection = TENON_RENDER_PROJECTION_PERSPECTIVE;

    TenonRenderLight light{};
    light.struct_size = sizeof(light);
    light.type = TENON_RENDER_LIGHT_DIRECTIONAL;
    light.direction = {-0.3f, -1.0f, -0.5f};
    light.color = {3.0f, 3.0f, 3.0f};
    light.intensity = 1.0f;

    TenonRenderFrameDesc frame{};
    frame.struct_size = sizeof(frame);
    frame.geometry = geometry;
    frame.camera = &camera;
    frame.lights = &light;
    frame.light_count = 1;
    frame.environment = {0.02f, 0.02f, 0.04f};
    frame.random_seed = 3;
    frame.reset_temporal_history = 1;

    TenonRenderImageDesc imageDesc{};
    imageDesc.struct_size = sizeof(imageDesc);
    imageDesc.extent = {64, 48};
    imageDesc.format = TENON_RENDER_IMAGE_RGBA8_UNORM;
    imageDesc.samples_per_pixel = 2;
    TenonRenderImage* image = tenon_render_image_create(&imageDesc);
    CHECK(image != nullptr);
    TenonRenderOfflineDesc offlineDesc{};
    offlineDesc.struct_size = sizeof(offlineDesc);
    offlineDesc.path = TENON_RENDER_PATH_CPU_REFERENCE_RAY_TRACING;
    offlineDesc.worker_count = 1;
    TenonRenderOffline* offline = tenon_render_offline_create(&offlineDesc);
    if (offline == nullptr) {
        std::fprintf(stderr, "offline create: %s\n", tenon_last_error());
    }
    CHECK(offline != nullptr);
    CHECK(tenon_render_offline_render(offline, &frame, image) == TENON_OK);

    unsigned char pixels[64 * 48 * 4];
    CHECK(tenon_render_image_get_pixels(image, pixels, sizeof(pixels)) ==
          TENON_OK);
    const size_t center = (24u * 64u + 32u) * 4u;
    CHECK(pixels[center] > 20);

    world.removeMeshRenderer(child);
    CHECK(instances.sync(world, bindings, geometry, error));
    CHECK(instances.activeCount() == 0);

    tenon_render_offline_destroy(offline);
    tenon_render_image_destroy(image);
    tenon_render_geometry_library_destroy(geometry);
    return 0;
}
