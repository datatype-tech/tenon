#include "scene/SceneWorld.h"

#include <cstddef>

namespace tenon::scene {

Entity SceneWorld::createEntity()
{
    if (!freeIndices_.empty()) {
        const uint32_t index = freeIndices_.back();
        freeIndices_.pop_back();
        EntitySlot& slot = slots_[index];
        slot.alive = true;
        ++liveCount_;
        return {index, slot.generation};
    }
    if (slots_.size() >= kInvalidEntityIndex) {
        return kInvalidEntity;
    }
    const uint32_t index = static_cast<uint32_t>(slots_.size());
    slots_.push_back(EntitySlot{});
    slots_.back().alive = true;
    ++liveCount_;
    return {index, slots_.back().generation};
}

bool SceneWorld::destroyEntity(Entity entity)
{
    if (!isAlive(entity)) {
        return false;
    }
    removeTransform(entity);
    meshRenderers_.remove(entity.index);
    cameras_.remove(entity.index);
    lights_.remove(entity.index);

    EntitySlot& slot = slots_[entity.index];
    slot.alive = false;
    ++slot.generation;
    if (slot.generation == 0) {
        slot.generation = 1;
    }
    freeIndices_.push_back(entity.index);
    --liveCount_;
    return true;
}

bool SceneWorld::isAlive(Entity entity) const noexcept
{
    return entity.index < slots_.size() &&
           slots_[entity.index].generation == entity.generation &&
           slots_[entity.index].alive;
}

uint32_t SceneWorld::entityCount() const noexcept
{
    return liveCount_;
}

uint32_t SceneWorld::entityCapacity() const noexcept
{
    return static_cast<uint32_t>(slots_.size());
}

void SceneWorld::reserveEntities(uint32_t capacity)
{
    slots_.reserve(capacity);
    freeIndices_.reserve(capacity);
    transforms_.reserve(capacity);
    meshRenderers_.reserve(capacity);
    cameras_.reserve(capacity);
    lights_.reserve(capacity);
}

Transform* SceneWorld::addTransform(Entity entity, Vec3 position, Quat rotation,
                                    Vec3 scale)
{
    Quat normalized;
    if (!isAlive(entity) || transforms_.find(entity.index) ||
        !finite(position) || !finite(scale) ||
        !normalizeQuaternion(rotation, normalized)) {
        return nullptr;
    }
    Transform transform;
    transform.position = position;
    transform.rotation = normalized;
    transform.scale = scale;
    transform.worldDirty = true;
    return &transforms_.add(entity.index, transform);
}

MeshRenderer* SceneWorld::addMeshRenderer(Entity entity,
                                          const MeshRenderer& renderer)
{
    if (!isAlive(entity) || meshRenderers_.find(entity.index)) {
        return nullptr;
    }
    return &meshRenderers_.add(entity.index, renderer);
}

bool SceneWorld::removeMeshRenderer(Entity entity)
{
    return isAlive(entity) && meshRenderers_.remove(entity.index);
}

Entity SceneWorld::meshRendererEntityAt(std::size_t slot) const noexcept
{
    const uint32_t index = meshRenderers_.entityAt(slot);
    if (index >= slots_.size()) {
        return kInvalidEntity;
    }
    return {index, slots_[index].generation};
}

Camera* SceneWorld::addCamera(Entity entity, const Camera& camera)
{
    if (!isAlive(entity) || cameras_.find(entity.index)) {
        return nullptr;
    }
    return &cameras_.add(entity.index, camera);
}

bool SceneWorld::removeCamera(Entity entity)
{
    return isAlive(entity) && cameras_.remove(entity.index);
}

Light* SceneWorld::addLight(Entity entity, const Light& light)
{
    if (!isAlive(entity) || lights_.find(entity.index)) {
        return nullptr;
    }
    return &lights_.add(entity.index, light);
}

bool SceneWorld::removeLight(Entity entity)
{
    return isAlive(entity) && lights_.remove(entity.index);
}

} // namespace tenon::scene
