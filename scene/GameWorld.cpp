#include "scene/GameWorld.h"

namespace tenon::scene {

GameWorld::GameWorld()
    : attributes_(scene_)
{
}

StaticEntityResult GameWorld::createStatic(std::string_view blockName)
{
    StaticEntityResult result;
    if (!BlockNameTable::isReferenceable(blockName)) {
        result.name = BlockNameResult::InvalidName;
        return result;
    }
    const Entity entity = scene_.createEntity();
    const BlockNameResult registered = names_.add(blockName, entity, scene_);
    if (registered != BlockNameResult::Ok) {
        scene_.destroyEntity(entity);
        result.name = registered;
        return result;
    }
    result.entity = entity;
    result.name = BlockNameResult::Ok;
    ++version_;
    return result;
}

SpawnResult GameWorld::spawn(std::string_view sourceBlock)
{
    SpawnResult result;
    if (!BlockNameTable::isReferenceable(sourceBlock)) {
        return result;
    }
    result.entity = scene_.createEntity();
    result.instanceName =
        BlockNameTable::instanceName(sourceBlock, spawnSerial_++);
    ++version_;
    return result;
}

bool GameWorld::destroy(Entity entity)
{
    if (!scene_.isAlive(entity)) {
        return false;
    }
    attributes_.clear(entity);
    names_.removeByEntity(entity);
    const bool destroyed = scene_.destroyEntity(entity);
    if (destroyed) {
        ++version_;
    }
    return destroyed;
}

bool GameWorld::setParent(Entity child, Entity parent)
{
    if (!scene_.isAlive(child)) {
        return false;
    }
    if (parent.valid() && !scene_.isAlive(parent)) {
        return false;
    }
    if (scene_.tryTransform(child) == nullptr) {
        scene_.addTransform(child);
    }
    if (parent.valid() && scene_.tryTransform(parent) == nullptr) {
        scene_.addTransform(parent);
    }
    return scene_.setParent(child, parent);
}

SceneWorld& GameWorld::scene() noexcept
{
    return scene_;
}

const SceneWorld& GameWorld::scene() const noexcept
{
    return scene_;
}

BlockNameTable& GameWorld::blockNames() noexcept
{
    return names_;
}

const BlockNameTable& GameWorld::blockNames() const noexcept
{
    return names_;
}

AttributeStore& GameWorld::attributes() noexcept
{
    return attributes_;
}

AttributeResult GameWorld::setAttribute(Entity entity, std::string_view key,
                                        const AttributeValue& value)
{
    return attributes_.set(entity, key, value);
}

std::uint64_t GameWorld::version() const noexcept
{
    return version_;
}

} // namespace tenon::scene
