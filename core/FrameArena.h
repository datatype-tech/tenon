#pragma once

#include <cstddef>
#include <string>

namespace tenon {

/// Linear frame allocator reset once per frame; not thread-safe.
class FrameArena {
public:
    static constexpr std::size_t kDefaultAlignment =
        alignof(std::max_align_t);

    FrameArena() noexcept = default;
    ~FrameArena();

    FrameArena(const FrameArena&) = delete;
    FrameArena& operator=(const FrameArena&) = delete;
    FrameArena(FrameArena&&) = delete;
    FrameArena& operator=(FrameArena&&) = delete;

    /// Allocates the backing buffer; capacity must be non-zero.
    bool initialize(std::size_t capacityBytes, std::string& error);
    void shutdown() noexcept;
    void reset() noexcept;

    /// Returns nullptr for an invalid alignment, zero size, or exhaustion.
    void* allocate(std::size_t size,
                   std::size_t alignment = kDefaultAlignment) noexcept;

    template <typename T>
    T* allocateArray(std::size_t count) noexcept
    {
        if (count > static_cast<std::size_t>(-1) / sizeof(T)) {
            return nullptr;
        }
        return static_cast<T*>(allocate(sizeof(T) * count, alignof(T)));
    }

    bool initialized() const noexcept { return base_ != nullptr; }
    std::size_t capacity() const noexcept { return capacity_; }
    std::size_t used() const noexcept { return used_; }
    std::size_t remaining() const noexcept { return capacity_ - used_; }

private:
    void* base_ = nullptr;
    std::size_t capacity_ = 0;
    std::size_t used_ = 0;
};

} // namespace tenon
