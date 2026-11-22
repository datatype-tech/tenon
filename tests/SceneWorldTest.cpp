#include "scene/SceneIteration.h"
#include "scene/SceneWorld.h"

#include <chrono>
#include <cmath>
#include <cstdio>
#include <vector>

#define CHECK(condition)                                                       \
    do {                                                                       \
        if (!(condition)) {                                                    \
            std::fprintf(stderr, "check failed at line %d: %s\n", __LINE__,   \
                         #condition);                                          \
            return false;                                                      \
        }                                                                      \
    } while (0)

namespace {

using namespace tenon::scene;

bool near(Vec3 a, Vec3 b)
{
    return std::fabs(a.x - b.x) <= 1.0e-4f &&
           std::fabs(a.y - b.y) <= 1.0e-4f &&
           std::fabs(a.z - b.z) <= 1.0e-4f;
}

bool testEntityLifecycle()
{
    SceneWorld world;
    const Entity first = world.createEntity();
    const Entity second = world.createEntity();
    CHECK(first.valid() && second.valid() && first != second);
    CHECK(world.isAlive(first) && world.isAlive(second));
    CHECK(world.entityCount() == 2);
    CHECK(world.addTransform(first) != nullptr);
    CHECK(world.setLocalPosition(first, {1.0f, 2.0f, 3.0f}));

    MeshRenderer renderer;
    renderer.meshId = 7;
    CHECK(world.addMeshRenderer(first, renderer) != nullptr);
    CHECK(world.destroyEntity(second));
    CHECK(!world.isAlive(second));
    CHECK(world.entityCount() == 1);

    const Entity recycled = world.createEntity();
    CHECK(recycled.index == second.index);
    CHECK(recycled.generation != second.generation);
    CHECK(world.isAlive(recycled));
    CHECK(!world.isAlive(second));
    CHECK(world.tryTransform(second) == nullptr);
    CHECK(world.tryMeshRenderer(second) == nullptr);
    CHECK(world.addTransform(second) == nullptr);
    CHECK(world.addMeshRenderer(second, renderer) == nullptr);
    CHECK(world.tryMeshRenderer(recycled) == nullptr);
    CHECK(world.addMeshRenderer(recycled, renderer) != nullptr);
    CHECK(world.tryMeshRenderer(second) == nullptr);
    CHECK(world.tryMeshRenderer(recycled)->meshId == 7);
    CHECK(!world.removeMeshRenderer(second));
    return true;
}

bool testHierarchyTransforms()
{
    SceneWorld world;
    const Entity root = world.createEntity();
    const Entity child = world.createEntity();
    const Entity grandchild = world.createEntity();
    CHECK(world.addTransform(root, {10.0f, 0.0f, 0.0f}) != nullptr);
    CHECK(world.addTransform(child) != nullptr);
    CHECK(world.addTransform(grandchild) != nullptr);
    CHECK(world.setParent(child, root));
    CHECK(world.setParent(grandchild, child));
    CHECK(world.parentOf(child) == root);
    CHECK(world.parentOf(grandchild) == child);
    CHECK(world.childrenOf(root) != nullptr &&
          world.childrenOf(root)->size() == 1);
    CHECK(world.childrenOf(child) != nullptr &&
          world.childrenOf(child)->size() == 1);

    CHECK(world.setLocalPosition(child, {0.0f, 0.0f, 5.0f}));
    CHECK(world.setLocalPosition(grandchild, {0.0f, 2.0f, 0.0f}));
    CHECK(world.setLocalRotation(root,
                                 quatFromAxisAngle({0.0f, 1.0f, 0.0f},
                                                   1.57079632679f)));
    CHECK(world.setLocalScale(root, {2.0f, 2.0f, 2.0f}));
    CHECK(near(transformPoint(world.worldTransform(grandchild), {}),
               {20.0f, 4.0f, 0.0f}));

    CHECK(world.setLocalPosition(root, {20.0f, 0.0f, 0.0f}));
    CHECK(near(transformPoint(world.worldTransform(grandchild), {}),
               {30.0f, 4.0f, 0.0f}));
    CHECK(world.setLocalPosition(child, {0.0f, 0.0f, 6.0f}));
    CHECK(near(transformPoint(world.worldTransform(grandchild), {}),
               {32.0f, 4.0f, 0.0f}));
    CHECK(world.setLocalRotation(root, {0.0f, 0.0f, 0.0f, 4.0f}));
    CHECK(near(transformPoint(world.worldTransform(grandchild), {}),
               {20.0f, 4.0f, 12.0f}));
    CHECK(!world.setLocalRotation(child, {0.0f, 0.0f, 0.0f, 0.0f}));
    return true;
}

bool testCycleRejection()
{
    SceneWorld world;
    const Entity a = world.createEntity();
    const Entity b = world.createEntity();
    const Entity c = world.createEntity();
    const Entity d = world.createEntity();
    CHECK(world.addTransform(a) != nullptr);
    CHECK(world.addTransform(b) != nullptr);
    CHECK(world.addTransform(c) != nullptr);
    CHECK(world.addTransform(d) != nullptr);
    CHECK(world.setParent(b, a));
    CHECK(world.setParent(c, b));
    CHECK(world.setParent(d, c));
    CHECK(!world.setParent(a, a));
    CHECK(!world.setParent(a, b));
    CHECK(!world.setParent(a, c));
    CHECK(!world.setParent(a, d));
    CHECK(world.parentOf(a) == kInvalidEntity);
    CHECK(world.parentOf(b) == a);
    CHECK(world.parentOf(c) == b);
    CHECK(world.parentOf(d) == c);

    CHECK(world.setParent(c, a));
    CHECK(world.parentOf(c) == a);
    CHECK(world.parentOf(d) == c);
    CHECK(world.childrenOf(b) != nullptr && world.childrenOf(b)->empty());
    CHECK(world.setParent(c, kInvalidEntity));
    CHECK(world.parentOf(c) == kInvalidEntity);
    CHECK(world.parentOf(d) == c);

    CHECK(world.setParent(c, b));
    CHECK(world.removeTransform(b));
    CHECK(world.isAlive(c) && world.isAlive(d));
    CHECK(world.parentOf(c) == a);
    CHECK(world.parentOf(d) == c);
    CHECK(world.tryTransform(b) == nullptr);
    return true;
}

bool testDestroyPromotion()
{
    SceneWorld world;
    const Entity root = world.createEntity();
    const Entity middle = world.createEntity();
    const Entity leaf = world.createEntity();
    CHECK(world.addTransform(root) != nullptr);
    CHECK(world.addTransform(middle) != nullptr);
    CHECK(world.addTransform(leaf) != nullptr);
    CHECK(world.setParent(middle, root));
    CHECK(world.setParent(leaf, middle));
    CHECK(world.addMeshRenderer(middle, MeshRenderer{3, 4, 1}) != nullptr);
    CHECK(world.addCamera(middle, Camera{}) != nullptr);
    CHECK(world.addLight(middle, Light{}) != nullptr);

    CHECK(world.destroyEntity(middle));
    CHECK(world.isAlive(root) && world.isAlive(leaf));
    CHECK(!world.isAlive(middle));
    CHECK(world.parentOf(leaf) == root);
    CHECK(world.tryMeshRenderer(middle) == nullptr);
    CHECK(world.tryCamera(middle) == nullptr);
    CHECK(world.tryLight(middle) == nullptr);
    CHECK(world.childrenOf(root) != nullptr);
    CHECK(world.childrenOf(root)->size() == 1);
    CHECK((*world.childrenOf(root))[0] == leaf);

    CHECK(world.destroyEntity(root));
    CHECK(world.isAlive(leaf));
    CHECK(world.parentOf(leaf) == kInvalidEntity);
    CHECK(world.childrenOf(leaf) != nullptr && world.childrenOf(leaf)->empty());
    return true;
}

bool testComponentsAndIteration()
{
    SceneWorld world;
    const Entity e0 = world.createEntity();
    const Entity e1 = world.createEntity();
    const Entity e2 = world.createEntity();
    CHECK(world.addTransform(e0) != nullptr);
    CHECK(world.addTransform(e1) != nullptr);
    CHECK(world.addTransform(e2) != nullptr);
    CHECK(world.addMeshRenderer(e0, MeshRenderer{10, 20, 1}) != nullptr);
    CHECK(world.addMeshRenderer(e1, MeshRenderer{11, 21, 0}) != nullptr);
    CHECK(world.addMeshRenderer(e2, MeshRenderer{12, 22, 1}) != nullptr);
    CHECK(world.addMeshRenderer(e1, MeshRenderer{}) == nullptr);
    CHECK(world.addTransform(e1) == nullptr);

    Camera camera;
    CHECK(camera.projection == CameraProjection::Perspective);
    CHECK(world.addCamera(e1, camera) != nullptr);
    CHECK(world.addCamera(e1, camera) == nullptr);
    Light light;
    light.type = LightType::Spot;
    light.outerConeDegrees = 50.0f;
    CHECK(world.addLight(e0, light) != nullptr);
    CHECK(world.tryLight(e0)->type == LightType::Spot);
    CHECK(world.removeCamera(e1));
    CHECK(!world.removeCamera(e1));
    CHECK(world.removeLight(e0));
    CHECK(!world.removeLight(e0));

    CHECK(world.removeTransform(e2));
    CHECK(world.tryTransform(e2) == nullptr);
    CHECK(world.addTransform(e2) != nullptr);
    CHECK(world.removeMeshRenderer(e0));
    CHECK(world.tryMeshRenderer(e0) == nullptr);
    CHECK(world.tryMeshRenderer(e2)->meshId == 12);
    CHECK(world.tryMeshRenderer(e1)->meshId == 11);

    std::vector<Entity> order;
    for (SceneMeshView view(world); view.next();) {
        order.push_back(view.entity());
    }
    CHECK(order.size() == 2 && order[0] == e2 && order[1] == e1);

    std::vector<SceneMeshInstance> snapshot;
    buildMeshInstances(world, snapshot);
    CHECK(snapshot.size() == 1);
    CHECK(snapshot[0].entity == e2 && snapshot[0].renderer.meshId == 12);
    CHECK(snapshot[0].renderer.materialId == 22);
    CHECK(near(transformPoint(snapshot[0].world, {}), {}));
    buildMeshInstances(world, snapshot, 0);
    CHECK(snapshot.empty());

    world.tryMeshRenderer(e1)->visibilityMask = 1;
    buildMeshInstances(world, snapshot);
    CHECK(snapshot.size() == 2);
    CHECK(snapshot[0].entity == e2 && snapshot[1].entity == e1);
    CHECK(snapshot[1].renderer.visibilityMask == 1);
    buildMeshInstances(world, snapshot);
    CHECK(snapshot.size() == 2 && snapshot[0].entity == e2 &&
          snapshot[1].entity == e1);

    CHECK(world.removeTransform(e2));
    buildMeshInstances(world, snapshot);
    CHECK(snapshot.size() == 1 && snapshot[0].entity == e1);
    CHECK(world.removeMeshRenderer(e1));
    CHECK(world.meshRendererCount() == 1);
    CHECK(world.removeMeshRenderer(e2));
    CHECK(world.meshRendererCount() == 0);
    buildMeshInstances(world, snapshot);
    CHECK(snapshot.empty());
    return true;
}

bool testLargeHierarchy()
{
    using Clock = std::chrono::steady_clock;
    constexpr uint32_t count = 100000;
    const auto start = Clock::now();
    SceneWorld world;
    world.reserveEntities(count);
    std::vector<Entity> entities(count);
    for (Entity& entity : entities) {
        entity = world.createEntity();
    }
    CHECK(world.entityCount() == count);
    CHECK(world.entityCapacity() >= count);
    CHECK(world.addTransform(entities[0]) != nullptr);
    for (uint32_t i = 1; i < count; ++i) {
        CHECK(world.addTransform(entities[i]) != nullptr);
        CHECK(world.setParent(entities[i], entities[i - 1]));
    }
    const auto built = Clock::now();

    const Mat4 initial = world.worldTransform(entities.back());
    CHECK(near(transformPoint(initial, {}), {}));
    const auto solved = Clock::now();

    CHECK(world.setLocalPosition(entities[0], {1.0f, 0.0f, 0.0f}));
    const Mat4 updated = world.worldTransform(entities.back());
    CHECK(near(transformPoint(updated, {}), {1.0f, 0.0f, 0.0f}));
    const auto propagated = Clock::now();

    const auto elapsed = [](Clock::time_point begin, Clock::time_point end) {
        return std::chrono::duration<double, std::milli>(end - begin).count();
    };
    std::printf("100k hierarchy: build %.1f ms, first solve %.1f ms, "
                "dirty propagate %.1f ms\n",
                elapsed(start, built), elapsed(built, solved),
                elapsed(solved, propagated));
    return true;
}

} // namespace

int main()
{
    if (!testEntityLifecycle() || !testHierarchyTransforms() ||
        !testCycleRejection() || !testDestroyPromotion() ||
        !testComponentsAndIteration() || !testLargeHierarchy()) {
        return 1;
    }
    return 0;
}
