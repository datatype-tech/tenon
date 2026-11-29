#pragma once

#include <cstdint>
#include <string>
#include <string_view>

#include "scene/SceneAttributeStore.h"
#include "scene/SceneBlockName.h"
#include "scene/SceneWorld.h"

namespace tenon::scene {

/* Static entity created from project files: carries a block name. */
struct StaticEntityResult {
    Entity entity{};
    BlockNameResult name = BlockNameResult::InvalidEntity;
    bool ok() const noexcept
    {
        return name == BlockNameResult::Ok;
    }
};

/* Dynamic instance created at runtime: no block name, diagnostic name only. */
struct SpawnResult {
    Entity entity{};
    std::string instanceName;
    bool ok() const noexcept
    {
        return entity.valid();
    }
};

/* Game tree of one running World (S1 world-model.md, 4.7 and D1/D5/D6).
 *
 * GameWorld composes the rendering scene graph with the block name table and
 * the attribute store. Every Handle inside a GameWorld is a scene::Entity;
 * nothing is duplicated. Script and lifecycle code goes through GameWorld and
 * never touches SceneWorld directly, while the render bridge keeps reading
 * SceneWorld and stays unaware of names and attributes. */
class GameWorld {
public:
    GameWorld();
    GameWorld(const GameWorld&) = delete;
    GameWorld& operator=(const GameWorld&) = delete;

    /* Creates an entity and registers its block name. On InvalidName or
     * Duplicate the entity is destroyed again and the table is untouched. */
    StaticEntityResult createStatic(std::string_view blockName);
    /* Creates a dynamic instance of `sourceBlock`. The source must be a
     * referenceable name; the instance itself is not registered. */
    SpawnResult spawn(std::string_view sourceBlock);
    /* Clears attributes, unregisters the block name, then destroys the
     * entity. Children are promoted by SceneWorld. */
    bool destroy(Entity entity);
    /* Parenting for logic entities: adds an identity Transform to either
     * side when missing, then applies SceneWorld::setParent (D5). */
    bool setParent(Entity child, Entity parent);

    SceneWorld& scene() noexcept;
    const SceneWorld& scene() const noexcept;
    BlockNameTable& blockNames() noexcept;
    const BlockNameTable& blockNames() const noexcept;
    AttributeStore& attributes() noexcept;
    AttributeResult setAttribute(Entity entity, std::string_view key,
                                 const AttributeValue& value);

    /* Increments on every create, spawn, destroy and block name change. */
    std::uint64_t version() const noexcept;

private:
    SceneWorld scene_;
    BlockNameTable names_;
    AttributeStore attributes_;
    std::uint64_t spawnSerial_ = 1;
    std::uint64_t version_ = 1;
};

} // namespace tenon::scene
