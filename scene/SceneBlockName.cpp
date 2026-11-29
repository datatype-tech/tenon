#include "scene/SceneBlockName.h"

namespace tenon::scene {

const char* blockNameMessage(BlockNameResult result) noexcept
{
    switch (result) {
    case BlockNameResult::Ok:
        return "ok";
    case BlockNameResult::InvalidName:
        return "block name must match [A-Za-z_][A-Za-z0-9_]*";
    case BlockNameResult::Duplicate:
        return "block name already registered";
    case BlockNameResult::InvalidEntity:
        return "entity is not alive";
    case BlockNameResult::NotFound:
        return "block name not found";
    }
    return "unknown";
}

bool BlockNameTable::isReferenceable(std::string_view name) noexcept
{
    if (name.empty()) {
        return false;
    }
    const char first = name[0];
    const bool firstOk = (first >= 'A' && first <= 'Z') ||
                         (first >= 'a' && first <= 'z') || first == '_';
    if (!firstOk) {
        return false;
    }
    for (std::size_t i = 1; i < name.size(); ++i) {
        const char c = name[i];
        const bool ok = (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') ||
                        (c >= '0' && c <= '9') || c == '_';
        if (!ok) {
            return false;
        }
    }
    return true;
}

std::string BlockNameTable::instanceName(std::string_view block,
                                         std::uint64_t serial)
{
    std::string result(block);
    result += '#';
    result += std::to_string(serial);
    return result;
}

BlockNameResult BlockNameTable::add(std::string_view name, Entity entity,
                                    const SceneWorld& world)
{
    if (!isReferenceable(name)) {
        return BlockNameResult::InvalidName;
    }
    if (!world.isAlive(entity)) {
        return BlockNameResult::InvalidEntity;
    }
    const auto inserted = names_.emplace(std::string(name), entity);
    if (!inserted.second) {
        return BlockNameResult::Duplicate;
    }
    ++version_;
    return BlockNameResult::Ok;
}

BlockNameResult BlockNameTable::find(std::string_view name,
                                     Entity& out) const noexcept
{
    const auto it = names_.find(name);
    if (it == names_.end()) {
        return BlockNameResult::NotFound;
    }
    out = it->second;
    return BlockNameResult::Ok;
}

BlockNameResult BlockNameTable::remove(std::string_view name) noexcept
{
    const auto it = names_.find(name);
    if (it == names_.end()) {
        return BlockNameResult::NotFound;
    }
    names_.erase(it);
    ++version_;
    return BlockNameResult::Ok;
}

bool BlockNameTable::removeByEntity(Entity entity) noexcept
{
    for (auto it = names_.begin(); it != names_.end(); ++it) {
        if (it->second == entity) {
            names_.erase(it);
            ++version_;
            return true;
        }
    }
    return false;
}

std::size_t BlockNameTable::size() const noexcept
{
    return names_.size();
}

std::uint64_t BlockNameTable::version() const noexcept
{
    return version_;
}

std::vector<std::string> BlockNameTable::names() const
{
    std::vector<std::string> result;
    result.reserve(names_.size());
    for (const auto& entry : names_) {
        result.push_back(entry.first);
    }
    return result;
}

std::vector<Entity> BlockNameTable::entities() const
{
    std::vector<Entity> result;
    result.reserve(names_.size());
    for (const auto& entry : names_) {
        result.push_back(entry.second);
    }
    return result;
}

} // namespace tenon::scene
