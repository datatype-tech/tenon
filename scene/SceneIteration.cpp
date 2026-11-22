#include "scene/SceneIteration.h"

#include <cstddef>
#include <vector>

namespace tenon::scene {

bool SceneMeshView::next()
{
    while (cursor_ < world_->meshRendererCount()) {
        const std::size_t slot = cursor_++;
        const MeshRenderer* renderer = world_->meshRendererAt(slot);
        const Entity entity = world_->meshRendererEntityAt(slot);
        if (!renderer || !world_->tryTransform(entity)) {
            continue;
        }
        entity_ = entity;
        renderer_ = renderer;
        return true;
    }
    entity_ = kInvalidEntity;
    renderer_ = nullptr;
    return false;
}

void buildMeshInstances(SceneWorld& world, std::vector<SceneMeshInstance>& out,
                        uint32_t visibilityMask)
{
    out.clear();
    if (visibilityMask == 0) {
        return;
    }
    if (out.capacity() < world.meshRendererCount()) {
        out.reserve(world.meshRendererCount());
    }
    for (SceneMeshView view(world); view.next();) {
        const MeshRenderer& renderer = view.meshRenderer();
        if ((renderer.visibilityMask & visibilityMask) == 0) {
            continue;
        }
        out.push_back(SceneMeshInstance{
            view.entity(), view.worldTransform(), renderer});
    }
}

} // namespace tenon::scene
