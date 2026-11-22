#pragma once

#include <cstdint>

namespace tenon::scene {

inline constexpr uint32_t kInvalidEntityIndex = 0xFFFFFFFFu;

/* Stable entity identity. The index addresses storage; the generation rejects
 * handles left over after destroy and index recycling. */
struct Entity {
    uint32_t index = kInvalidEntityIndex;
    uint32_t generation = 0;

    constexpr bool valid() const noexcept
    {
        return index != kInvalidEntityIndex;
    }

    friend constexpr bool operator==(Entity lhs, Entity rhs) noexcept
    {
        return lhs.index == rhs.index && lhs.generation == rhs.generation;
    }

    friend constexpr bool operator!=(Entity lhs, Entity rhs) noexcept
    {
        return !(lhs == rhs);
    }
};

inline constexpr Entity kInvalidEntity{};

} // namespace tenon::scene
