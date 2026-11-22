#pragma once

#include <cstddef>
#include <cstdint>
#include <vector>

#include "scene/SceneComponents.h"
#include "scene/SceneWorld.h"

namespace tenon::scene {

/* Iterates alive mesh renderers that also have a Transform, in dense mesh
 * component order. Structural component changes invalidate the view. */
class SceneMeshView {
public:
    explicit SceneMeshView(SceneWorld& world) noexcept : world_(&world) {}

    bool next();
    Entity entity() const noexcept
    {
        return entity_;
    }
    const MeshRenderer& meshRenderer() const noexcept
    {
        return *renderer_;
    }
    Mat4 worldTransform()
    {
        return world_->worldTransform(entity_);
    }

private:
    SceneWorld* world_;
    std::size_t cursor_ = 0;
    Entity entity_{};
    const MeshRenderer* renderer_ = nullptr;
};

struct SceneMeshInstance {
    Entity entity;
    Mat4 world;
    MeshRenderer renderer;
};

/* Rebuilds out in SceneMeshView order, keeping the caller's capacity. Entries
 * whose visibility mask shares no bit with visibilityMask are omitted. */
void buildMeshInstances(
    SceneWorld& world, std::vector<SceneMeshInstance>& out,
    uint32_t visibilityMask = kAllVisibilityLayers);

} // namespace tenon::scene
