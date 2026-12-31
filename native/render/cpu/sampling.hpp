#ifndef TENON_CPU_SAMPLING_HPP
#define TENON_CPU_SAMPLING_HPP
#include <cstdint>

/** Matches engine/render/cpu/sampling.bid and the ray pipeline. All arithmetic
 * in the permutation wraps at 32 bits, independent of scanline scheduling. */
namespace tenon::sampling {
inline constexpr uint32_t stride = 2654435769u;
inline uint32_t hash(uint32_t n) {
    n = n * 747796405u + 2891336453u;
    n = (n + n / 65536u) * 1597334677u + 3812015801u;
    return (n + n / 32768u) * 668265263u + 374761393u;
}
inline double uniform(uint32_t i) {
    return (hash(i) >> 8u) / 16777216.0;
}
} /** namespace tenon::sampling */
#endif
