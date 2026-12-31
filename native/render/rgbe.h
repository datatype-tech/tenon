#ifndef TENON_RGBE_H
#define TENON_RGBE_H
#include <stdint.h>
#include <string.h>

/** RGBE mantissas have eight bits. Construct 2^(exponent - 136) exactly,
 * including the ten possible subnormal binary32 powers, without a libm call. */
static inline float rgbe_scale(uint32_t pixel) {
    unsigned e = pixel >> 24;
    uint32_t bits = e > 9 ? (e - 9) << 23 : 1u << (e + 13);
    float scale;
    memcpy(&scale, &bits, sizeof(bits));
    return scale;
}
#endif
