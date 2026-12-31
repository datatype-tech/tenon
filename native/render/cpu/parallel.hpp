#ifndef TENON_PARALLEL_HPP
#define TENON_PARALLEL_HPP
#ifdef TENON_TBB_ROWS
#include <oneapi/tbb/parallel_for.h>
#endif
#include <cstdint>

namespace tenon {
template <class F> bool rows(uint32_t count, F render) noexcept {
#ifdef TENON_TBB_ROWS
    /** Embree already owns a TBB worker pool. Synchronous ranges never outlive
     * the frame or call Bid on a worker. Keep tiny images on the calling thread. */
    try {
        if (count >= 32) {
            oneapi::tbb::parallel_for(oneapi::tbb::blocked_range<uint32_t>(0, count, 4),
                                      [&](const auto& range) {
                                          for (auto y = range.begin(); y < range.end(); ++y)
                                              render(y);
                                      });
            return true;
        }
    } catch (...) {
        return false;
    }
#endif
    for (uint32_t y = 0; y < count; ++y)
        render(y);
    return true;
}
} /** namespace tenon */
#endif
