#pragma once

#include <cstdint>
#include <map>
#include <string>
#include <string_view>
#include <vector>

#include "scene/SceneWorld.h"

namespace tenon::scene {

enum class BlockNameResult {
    Ok,
    InvalidName,
    Duplicate,
    InvalidEntity,
    NotFound,
};

const char* blockNameMessage(BlockNameResult result) noexcept;

/* Block name table of one World (S1 world-model.md, 4.3 and D1).
 *
 * Only static entities from project files are registered. A duplicate name
 * is a load error, never a silent overwrite. Dynamic instances from
 * spawn() get a diagnostic instance name and are deliberately not
 * registered, so `$name` can only ever address static entities and the
 * table only changes through loading or destruction of static entities.
 * The version number is what VM inline caches compare against. */
class BlockNameTable {
public:
    /* Registers `name` for a live entity. */
    BlockNameResult add(std::string_view name, Entity entity,
                        const SceneWorld& world);
    BlockNameResult find(std::string_view name, Entity& out) const noexcept;
    BlockNameResult remove(std::string_view name) noexcept;
    /* Removes whichever name points at `entity`; returns true when found. */
    bool removeByEntity(Entity entity) noexcept;

    std::size_t size() const noexcept;
    std::uint64_t version() const noexcept;
    /* Names in byte order, independent of insertion order (S6). */
    std::vector<std::string> names() const;
    std::vector<Entity> entities() const;

    /* A name that `$` may address: [A-Za-z_][A-Za-z0-9_]*. Display names
     * with spaces or Unicode are not referenceable and are rejected here. */
    static bool isReferenceable(std::string_view name) noexcept;
    /* Dynamic instance name (D1): "<block>#<serial>", serials never repeat
     * within one World. Diagnostic only; never registered. */
    static std::string instanceName(std::string_view block,
                                    std::uint64_t serial);

private:
    std::map<std::string, Entity, std::less<>> names_;
    std::uint64_t version_ = 1;
};

} // namespace tenon::scene
