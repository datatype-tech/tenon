#pragma once

#include <cstddef>
#include <cstdint>
#include <string>
#include <string_view>
#include <vector>

#include "scene/SceneAttributeValue.h"
#include "scene/SceneWorld.h"

namespace tenon::scene {

enum class AttributeResult {
    Ok,
    InvalidEntity,
    InvalidKey,
    DuplicateKey,
    NotFound,
    TypeMismatch,
};

/* One key/value pair. Keys are unique per entity and kept sorted so iteration
 * is deterministic (S6) without depending on insertion order. */
struct AttributeEntry {
    std::string key;
    AttributeValue value;
};

/* Per-entity attribute storage on top of a SceneWorld. Attributes belong to
 * the entity: they cannot be addressed separately, are cleared by
 * GameWorld::destroy and never outlive their entity. */
class AttributeStore {
public:
    explicit AttributeStore(const SceneWorld& world);

    /* Adds the key or replaces an existing one. Replacement requires the same
     * AttributeType (D4); a different type is TypeMismatch and writes
     * nothing. */
    AttributeResult set(Entity entity, std::string_view key,
                        const AttributeValue& value);
    /* Adds the key only; an existing key is DuplicateKey. */
    AttributeResult add(Entity entity, std::string_view key,
                        const AttributeValue& value);
    const AttributeValue* find(Entity entity, std::string_view key) const
        noexcept;
    AttributeResult remove(Entity entity, std::string_view key);
    /* Sorted by key; valid until the next mutation for that entity. */
    const std::vector<AttributeEntry>* entriesOf(Entity entity) const noexcept;
    std::size_t countOf(Entity entity) const noexcept;
    std::size_t entityCount() const noexcept;
    /* Drops every attribute of the entity; called before the entity is
     * destroyed so a recycled index never inherits stale values. */
    void clear(Entity entity) noexcept;

private:
    struct EntityAttributes {
        Entity entity{};
        std::vector<AttributeEntry> entries;
    };

    EntityAttributes* recordFor(Entity entity) noexcept;
    const EntityAttributes* recordFor(Entity entity) const noexcept;
    static std::size_t lowerBound(const std::vector<AttributeEntry>& entries,
                                  std::string_view key);

    std::vector<EntityAttributes> byIndex_;
    const SceneWorld& world_;
    std::size_t entityCount_ = 0;
};

} // namespace tenon::scene
