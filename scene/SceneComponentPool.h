#pragma once

#include <cstddef>
#include <cstdint>
#include <utility>
#include <vector>

namespace tenon::scene {

/* Dense component array with a sparse entity-index map. Removing a component
 * swap-removes the last dense element and patches the moved entity's sparse
 * entry, so lookups stay O(1) and no per-entity container is allocated. */
template <typename T>
class ComponentPool {
public:
    static constexpr uint32_t kMissing = 0xFFFFFFFFu;

    T& add(uint32_t entityIndex, const T& value)
    {
        ensureSparse(entityIndex);
        T stored(value);
        const uint32_t slot = static_cast<uint32_t>(dense_.size());
        dense_.push_back(std::move(stored));
        entities_.push_back(entityIndex);
        sparse_[entityIndex] = slot;
        return dense_.back();
    }

    T* find(uint32_t entityIndex) noexcept
    {
        if (entityIndex >= sparse_.size()) {
            return nullptr;
        }
        const uint32_t slot = sparse_[entityIndex];
        return slot == kMissing ? nullptr : &dense_[slot];
    }

    const T* find(uint32_t entityIndex) const noexcept
    {
        if (entityIndex >= sparse_.size()) {
            return nullptr;
        }
        const uint32_t slot = sparse_[entityIndex];
        return slot == kMissing ? nullptr : &dense_[slot];
    }

    bool remove(uint32_t entityIndex)
    {
        if (entityIndex >= sparse_.size()) {
            return false;
        }
        const uint32_t slot = sparse_[entityIndex];
        if (slot == kMissing) {
            return false;
        }
        const uint32_t last = static_cast<uint32_t>(dense_.size() - 1);
        if (slot != last) {
            dense_[slot] = std::move(dense_[last]);
            entities_[slot] = entities_[last];
            sparse_[entities_[slot]] = slot;
        }
        dense_.pop_back();
        entities_.pop_back();
        sparse_[entityIndex] = kMissing;
        return true;
    }

    std::size_t size() const noexcept
    {
        return dense_.size();
    }

    T* at(std::size_t slot) noexcept
    {
        return slot < dense_.size() ? &dense_[slot] : nullptr;
    }

    const T* at(std::size_t slot) const noexcept
    {
        return slot < dense_.size() ? &dense_[slot] : nullptr;
    }

    uint32_t entityAt(std::size_t slot) const noexcept
    {
        return slot < entities_.size() ? entities_[slot] : kMissing;
    }

    void reserve(uint32_t entityCapacity)
    {
        if (sparse_.size() < entityCapacity) {
            sparse_.resize(entityCapacity, kMissing);
        }
    }

private:
    void ensureSparse(uint32_t entityIndex)
    {
        if (entityIndex < sparse_.size()) {
            return;
        }
        std::size_t next = sparse_.empty() ? 1 : sparse_.size();
        while (next <= entityIndex) {
            next *= 2;
        }
        sparse_.resize(next, kMissing);
    }

    std::vector<T> dense_;
    std::vector<uint32_t> entities_;
    std::vector<uint32_t> sparse_;
};

} // namespace tenon::scene
