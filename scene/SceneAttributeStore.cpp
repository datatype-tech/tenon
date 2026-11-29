#include "scene/SceneAttributeStore.h"

#include <algorithm>

namespace tenon::scene {

AttributeStore::AttributeStore(const SceneWorld& world)
    : world_(world)
{
}

AttributeStore::EntityAttributes* AttributeStore::recordFor(Entity entity)
    noexcept
{
    if (entity.index >= byIndex_.size()) {
        return nullptr;
    }
    EntityAttributes& record = byIndex_[entity.index];
    return record.entity == entity ? &record : nullptr;
}

const AttributeStore::EntityAttributes* AttributeStore::recordFor(
    Entity entity) const noexcept
{
    if (entity.index >= byIndex_.size()) {
        return nullptr;
    }
    const EntityAttributes& record = byIndex_[entity.index];
    return record.entity == entity ? &record : nullptr;
}

std::size_t AttributeStore::lowerBound(const std::vector<AttributeEntry>&
                                           entries,
                                       std::string_view key)
{
    std::size_t low = 0;
    std::size_t high = entries.size();
    while (low < high) {
        const std::size_t mid = low + (high - low) / 2;
        if (entries[mid].key.compare(key) < 0) {
            low = mid + 1;
        } else {
            high = mid;
        }
    }
    return low;
}

AttributeResult AttributeStore::set(Entity entity, std::string_view key,
                                    const AttributeValue& value)
{
    if (key.empty()) {
        return AttributeResult::InvalidKey;
    }
    if (!world_.isAlive(entity)) {
        return AttributeResult::InvalidEntity;
    }
    if (entity.index >= byIndex_.size()) {
        byIndex_.resize(static_cast<std::size_t>(entity.index) + 1);
    }
    EntityAttributes& record = byIndex_[entity.index];
    if (record.entity != entity) {
        if (record.entity.valid()) {
            return AttributeResult::InvalidEntity;
        }
        record.entity = entity;
        record.entries.clear();
        ++entityCount_;
    }
    const std::size_t position = lowerBound(record.entries, key);
    if (position < record.entries.size() &&
        record.entries[position].key == key) {
        if (record.entries[position].value.type != value.type) {
            return AttributeResult::TypeMismatch;
        }
        record.entries[position].value = value;
        return AttributeResult::Ok;
    }
    record.entries.insert(record.entries.begin() + static_cast<std::ptrdiff_t>(
                             position),
                          AttributeEntry{std::string(key), value});
    return AttributeResult::Ok;
}

AttributeResult AttributeStore::add(Entity entity, std::string_view key,
                                    const AttributeValue& value)
{
    if (key.empty()) {
        return AttributeResult::InvalidKey;
    }
    if (find(entity, key) != nullptr) {
        return AttributeResult::DuplicateKey;
    }
    return set(entity, key, value);
}

const AttributeValue* AttributeStore::find(Entity entity,
                                           std::string_view key) const
    noexcept
{
    const EntityAttributes* record = recordFor(entity);
    if (record == nullptr) {
        return nullptr;
    }
    const std::size_t position = lowerBound(record->entries, key);
    if (position < record->entries.size() && record->entries[position].key ==
                                                  key) {
        return &record->entries[position].value;
    }
    return nullptr;
}

AttributeResult AttributeStore::remove(Entity entity, std::string_view key)
{
    EntityAttributes* record = recordFor(entity);
    if (record == nullptr) {
        return AttributeResult::NotFound;
    }
    const std::size_t position = lowerBound(record->entries, key);
    if (position >= record->entries.size() ||
        record->entries[position].key != key) {
        return AttributeResult::NotFound;
    }
    record->entries.erase(record->entries.begin() +
                          static_cast<std::ptrdiff_t>(position));
    return AttributeResult::Ok;
}

const std::vector<AttributeEntry>* AttributeStore::entriesOf(
    Entity entity) const noexcept
{
    const EntityAttributes* record = recordFor(entity);
    return record == nullptr ? nullptr : &record->entries;
}

std::size_t AttributeStore::countOf(Entity entity) const noexcept
{
    const EntityAttributes* record = recordFor(entity);
    return record == nullptr ? 0 : record->entries.size();
}

std::size_t AttributeStore::entityCount() const noexcept
{
    return entityCount_;
}

void AttributeStore::clear(Entity entity) noexcept
{
    EntityAttributes* record = recordFor(entity);
    if (record == nullptr) {
        return;
    }
    record->entries.clear();
    record->entity = Entity{};
    if (entityCount_ > 0) {
        --entityCount_;
    }
}

} // namespace tenon::scene
