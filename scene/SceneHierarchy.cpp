#include "scene/SceneWorld.h"

#include <cstddef>
#include <vector>

namespace tenon::scene {

void SceneWorld::markSubtreeDirty(Entity entity)
{
    Transform* root = transforms_.find(entity.index);
    // A dirty node implies dirty descendants, so an already-dirty subtree needs
    // no second walk.
    if (!root || root->worldDirty) {
        return;
    }
    root->worldDirty = true;
    if (root->children.empty()) {
        return;
    }
    std::vector<Entity> stack;
    for (const Entity child : root->children) {
        const Transform* childTransform = transforms_.find(child.index);
        if (childTransform && !childTransform->worldDirty) {
            stack.push_back(child);
        }
    }
    while (!stack.empty()) {
        const Entity current = stack.back();
        stack.pop_back();
        Transform* transform = transforms_.find(current.index);
        if (!transform || transform->worldDirty) {
            continue;
        }
        transform->worldDirty = true;
        for (const Entity child : transform->children) {
            const Transform* childTransform = transforms_.find(child.index);
            if (childTransform && !childTransform->worldDirty) {
                stack.push_back(child);
            }
        }
    }
}

bool SceneWorld::isInSubtree(Entity root, Entity candidate) const
{
    if (root == candidate) {
        return true;
    }
    const Transform* rootTransform = transforms_.find(root.index);
    if (!rootTransform || rootTransform->children.empty()) {
        return false;
    }
    std::vector<Entity> stack;
    stack.push_back(root);
    while (!stack.empty()) {
        const Entity current = stack.back();
        stack.pop_back();
        if (current == candidate) {
            return true;
        }
        const Transform* transform = transforms_.find(current.index);
        if (!transform) {
            continue;
        }
        for (const Entity child : transform->children) {
            stack.push_back(child);
        }
    }
    return false;
}

void SceneWorld::detachFromParent(Entity entity, Transform& transform)
{
    if (!transform.parent.valid()) {
        return;
    }
    Transform* parentTransform = transforms_.find(transform.parent.index);
    if (!parentTransform) {
        return;
    }
    std::vector<Entity>& siblings = parentTransform->children;
    for (std::size_t i = 0; i < siblings.size(); ++i) {
        if (siblings[i] == entity) {
            siblings[i] = siblings.back();
            siblings.pop_back();
            return;
        }
    }
}

/* checkCycles is false only for promotions performed while removing a
 * transform, where the new parent is a known ancestor of the child. */
bool SceneWorld::reparent(Entity child, Entity parent, bool checkCycles)
{
    if (!isAlive(child)) {
        return false;
    }
    Transform* childTransform = transforms_.find(child.index);
    if (!childTransform) {
        return false;
    }
    if (!parent.valid()) {
        if (!childTransform->parent.valid()) {
            return true;
        }
        detachFromParent(child, *childTransform);
        childTransform->parent = kInvalidEntity;
        markSubtreeDirty(child);
        return true;
    }
    if (parent == child || !isAlive(parent)) {
        return false;
    }
    Transform* parentTransform = transforms_.find(parent.index);
    if (!parentTransform) {
        return false;
    }
    if (childTransform->parent == parent) {
        return true;
    }
    if (checkCycles && isInSubtree(child, parent)) {
        return false;
    }
    detachFromParent(child, *childTransform);
    parentTransform->children.push_back(child);
    childTransform->parent = parent;
    markSubtreeDirty(child);
    return true;
}

bool SceneWorld::setParent(Entity child, Entity parent)
{
    return reparent(child, parent, true);
}

Entity SceneWorld::parentOf(Entity entity) const noexcept
{
    const Transform* transform = tryTransform(entity);
    return transform ? transform->parent : kInvalidEntity;
}

const std::vector<Entity>* SceneWorld::childrenOf(Entity entity) const noexcept
{
    const Transform* transform = tryTransform(entity);
    return transform ? &transform->children : nullptr;
}

bool SceneWorld::setLocalPosition(Entity entity, Vec3 position)
{
    Transform* transform = tryTransform(entity);
    if (!transform || !finite(position)) {
        return false;
    }
    transform->position = position;
    markSubtreeDirty(entity);
    return true;
}

bool SceneWorld::setLocalRotation(Entity entity, Quat rotation)
{
    Transform* transform = tryTransform(entity);
    Quat normalized;
    if (!transform || !normalizeQuaternion(rotation, normalized)) {
        return false;
    }
    transform->rotation = normalized;
    markSubtreeDirty(entity);
    return true;
}

bool SceneWorld::setLocalScale(Entity entity, Vec3 scale)
{
    Transform* transform = tryTransform(entity);
    if (!transform || !finite(scale)) {
        return false;
    }
    transform->scale = scale;
    markSubtreeDirty(entity);
    return true;
}

bool SceneWorld::setLocalTransform(Entity entity, Vec3 position, Quat rotation,
                                   Vec3 scale)
{
    Transform* transform = tryTransform(entity);
    Quat normalized;
    if (!transform || !finite(position) || !finite(scale) ||
        !normalizeQuaternion(rotation, normalized)) {
        return false;
    }
    transform->position = position;
    transform->rotation = normalized;
    transform->scale = scale;
    markSubtreeDirty(entity);
    return true;
}

Mat4 SceneWorld::worldTransform(Entity entity)
{
    if (!isAlive(entity)) {
        return Mat4{};
    }
    Transform* target = transforms_.find(entity.index);
    if (!target) {
        return Mat4{};
    }
    if (!target->worldDirty) {
        return target->world;
    }

    // Walk ancestors with an explicit vector and solve top-down. No recursion,
    // so arbitrarily deep chains cannot exhaust the call stack.
    std::vector<Entity> chain;
    Entity current = entity;
    while (true) {
        Transform* node = transforms_.find(current.index);
        if (!node || !node->worldDirty) {
            break;
        }
        chain.push_back(current);
        if (!node->parent.valid()) {
            break;
        }
        current = node->parent;
    }
    for (std::size_t i = chain.size(); i > 0; --i) {
        Transform* node = transforms_.find(chain[i - 1].index);
        if (!node) {
            continue;
        }
        Mat4 parentWorld{};
        if (node->parent.valid()) {
            const Transform* parentTransform =
                transforms_.find(node->parent.index);
            if (parentTransform) {
                parentWorld = parentTransform->world;
            }
        }
        node->world = matrixMultiply(
            parentWorld,
            trsMatrix(node->position, node->rotation, node->scale));
        node->worldDirty = false;
    }
    return target->world;
}

bool SceneWorld::removeTransform(Entity entity)
{
    if (!isAlive(entity)) {
        return false;
    }
    Transform* transform = transforms_.find(entity.index);
    if (!transform) {
        return false;
    }

    // Promote children to the removed node's parent (or the root) before the
    // transform disappears, so no child keeps a parent handle to a dead node.
    const Entity parent = transform->parent;
    while (!transform->children.empty()) {
        const Entity child = transform->children.back();
        if (!reparent(child, parent, false)) {
            transform->children.pop_back();
            Transform* childTransform =
                isAlive(child) ? transforms_.find(child.index) : nullptr;
            if (childTransform) {
                childTransform->parent = kInvalidEntity;
                markSubtreeDirty(child);
            }
        }
    }
    detachFromParent(entity, *transform);
    transforms_.remove(entity.index);
    return true;
}

} // namespace tenon::scene
