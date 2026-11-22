#pragma once

#include <cstddef>
#include <cstdint>
#include <vector>

#include "scene/SceneComponentPool.h"
#include "scene/SceneComponents.h"
#include "scene/SceneEntity.h"
#include "scene/SceneMath.h"

namespace tenon::scene {

/* Entity/component scene graph. Entity handles stay valid across component
 * storage moves and are invalidated by destroy. Component pointers are views
 * valid until the next component add or remove of that component type. */
class SceneWorld {
public:
    SceneWorld() = default;
    SceneWorld(const SceneWorld&) = delete;
    SceneWorld& operator=(const SceneWorld&) = delete;

    Entity createEntity();
    /* Destroys the entity and its components. Children are promoted to the
     * destroyed entity's parent, or become roots when it had no parent, so no
     * child keeps a parent handle to a dead entity. */
    bool destroyEntity(Entity entity);
    bool isAlive(Entity entity) const noexcept;
    uint32_t entityCount() const noexcept;
    /* High-water number of entity index slots allocated; destroy does not
     * lower it because the slots are recycled. */
    uint32_t entityCapacity() const noexcept;
    void reserveEntities(uint32_t capacity);

    Transform* tryTransform(Entity entity) noexcept
    {
        return isAlive(entity) ? transforms_.find(entity.index) : nullptr;
    }

    const Transform* tryTransform(Entity entity) const noexcept
    {
        return isAlive(entity) ? transforms_.find(entity.index) : nullptr;
    }

    Transform* addTransform(Entity entity, Vec3 position = {}, Quat rotation = {},
                            Vec3 scale = {1.0f, 1.0f, 1.0f});
    /* Removes the transform and promotes its children to its parent or root. */
    bool removeTransform(Entity entity);
    bool setLocalPosition(Entity entity, Vec3 position);
    bool setLocalRotation(Entity entity, Quat rotation);
    bool setLocalScale(Entity entity, Vec3 scale);
    bool setLocalTransform(Entity entity, Vec3 position, Quat rotation,
                           Vec3 scale);
    /* Returns the lazily updated world matrix, or identity when the entity has
     * no transform. */
    Mat4 worldTransform(Entity entity);
    /* Both entities need a Transform. Rejects self-parenting and cycles caused
     * by parenting an ancestor below one of its descendants. A null parent
     * detaches to the root. */
    bool setParent(Entity child, Entity parent);
    Entity parentOf(Entity entity) const noexcept;
    const std::vector<Entity>* childrenOf(Entity entity) const noexcept;

    MeshRenderer* tryMeshRenderer(Entity entity) noexcept
    {
        return isAlive(entity) ? meshRenderers_.find(entity.index) : nullptr;
    }

    const MeshRenderer* tryMeshRenderer(Entity entity) const noexcept
    {
        return isAlive(entity) ? meshRenderers_.find(entity.index) : nullptr;
    }

    MeshRenderer* addMeshRenderer(Entity entity, const MeshRenderer& renderer);
    bool removeMeshRenderer(Entity entity);
    std::size_t meshRendererCount() const noexcept
    {
        return meshRenderers_.size();
    }
    Entity meshRendererEntityAt(std::size_t slot) const noexcept;
    const MeshRenderer* meshRendererAt(std::size_t slot) const noexcept
    {
        return meshRenderers_.at(slot);
    }

    Camera* tryCamera(Entity entity) noexcept
    {
        return isAlive(entity) ? cameras_.find(entity.index) : nullptr;
    }

    const Camera* tryCamera(Entity entity) const noexcept
    {
        return isAlive(entity) ? cameras_.find(entity.index) : nullptr;
    }

    Camera* addCamera(Entity entity, const Camera& camera);
    bool removeCamera(Entity entity);

    Light* tryLight(Entity entity) noexcept
    {
        return isAlive(entity) ? lights_.find(entity.index) : nullptr;
    }

    const Light* tryLight(Entity entity) const noexcept
    {
        return isAlive(entity) ? lights_.find(entity.index) : nullptr;
    }

    Light* addLight(Entity entity, const Light& light);
    bool removeLight(Entity entity);

private:
    struct EntitySlot {
        uint32_t generation = 1;
        bool alive = false;
    };

    bool reparent(Entity child, Entity parent, bool checkCycles);
    bool isInSubtree(Entity root, Entity candidate) const;
    void markSubtreeDirty(Entity entity);
    void detachFromParent(Entity entity, Transform& transform);

    std::vector<EntitySlot> slots_;
    std::vector<uint32_t> freeIndices_;
    uint32_t liveCount_ = 0;
    ComponentPool<Transform> transforms_;
    ComponentPool<MeshRenderer> meshRenderers_;
    ComponentPool<Camera> cameras_;
    ComponentPool<Light> lights_;
};

} // namespace tenon::scene
