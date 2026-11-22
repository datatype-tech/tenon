#include "core/FrameArena.h"

#include <cstdint>
#include <limits>
#include <new>

namespace tenon {
namespace {

bool isPowerOfTwo(std::size_t value) noexcept
{
    return value != 0 && (value & (value - 1)) == 0;
}

} // namespace

FrameArena::~FrameArena()
{
    shutdown();
}

bool FrameArena::initialize(std::size_t capacityBytes, std::string& error)
{
    if (base_ != nullptr) {
        error = "frame arena is already initialized";
        return false;
    }
    if (capacityBytes == 0) {
        error = "frame arena capacity must be positive";
        return false;
    }
    try {
        base_ = ::operator new(capacityBytes,
                               std::align_val_t(kDefaultAlignment));
    } catch (const std::bad_alloc&) {
        error = "frame arena allocation failed";
        return false;
    }
    capacity_ = capacityBytes;
    used_ = 0;
    return true;
}

void FrameArena::shutdown() noexcept
{
    if (base_ != nullptr) {
        ::operator delete(base_, std::align_val_t(kDefaultAlignment));
    }
    base_ = nullptr;
    capacity_ = 0;
    used_ = 0;
}

void FrameArena::reset() noexcept
{
    used_ = 0;
}

void* FrameArena::allocate(std::size_t size,
                           std::size_t alignment) noexcept
{
    if (base_ == nullptr || size == 0 || !isPowerOfTwo(alignment)) {
        return nullptr;
    }
    const std::uintptr_t current =
        reinterpret_cast<std::uintptr_t>(base_) + used_;
    const std::uintptr_t limit =
        (std::numeric_limits<std::uintptr_t>::max)();
    if (alignment - 1 > limit - current) {
        return nullptr;
    }
    const std::uintptr_t aligned =
        (current + alignment - 1) &
        ~(static_cast<std::uintptr_t>(alignment) - 1);
    const std::size_t padding =
        static_cast<std::size_t>(aligned - current);
    if (padding > capacity_ - used_) {
        return nullptr;
    }
    if (size > capacity_ - used_ - padding) {
        return nullptr;
    }
    used_ += padding + size;
    return reinterpret_cast<void*>(aligned);
}

} // namespace tenon
