#ifndef TENON_PHOTO_PACKET_H
#define TENON_PHOTO_PACKET_H
#include <wasm_simd128.h>

/** Load two adjacent child boxes. Lanes contain low and high endpoints of
 * the left child followed by those of the right. Never load outside the pair.
 * The fourth field of each row is a node index or count, not a coordinate.
 */
static inline void intervals(const PhotoNode* pair, PhotoRay ray, V3 inv, float* a, float* b) {
    _Static_assert(sizeof(PhotoNode) == 32, "packed BVH nodes");
    const unsigned char* data = (const unsigned char*)pair;
    v128_t lo = wasm_v128_load(data);
    v128_t hi = wasm_v128_load(data + 16);
    v128_t next_lo = wasm_v128_load(data + 32);
    v128_t next_hi = wasm_v128_load(data + 48);
    v128_t xy = wasm_i32x4_shuffle(lo, hi, 0, 4, 1, 5);
    v128_t uv = wasm_i32x4_shuffle(next_lo, next_hi, 0, 4, 1, 5);
    v128_t z0 = wasm_i32x4_shuffle(lo, hi, 2, 6, 2, 6);
    v128_t z1 = wasm_i32x4_shuffle(next_lo, next_hi, 2, 6, 2, 6);
    v128_t x = wasm_i32x4_shuffle(xy, uv, 0, 1, 4, 5);
    v128_t y = wasm_i32x4_shuffle(xy, uv, 2, 3, 6, 7);
    v128_t z = wasm_i32x4_shuffle(z0, z1, 0, 1, 4, 5);
    x = wasm_f32x4_mul(wasm_f32x4_sub(x, wasm_f32x4_splat(ray.start.x)), wasm_f32x4_splat(inv.x));
    y = wasm_f32x4_mul(wasm_f32x4_sub(y, wasm_f32x4_splat(ray.start.y)), wasm_f32x4_splat(inv.y));
    z = wasm_f32x4_mul(wasm_f32x4_sub(z, wasm_f32x4_splat(ray.start.z)), wasm_f32x4_splat(inv.z));
    v128_t xx = wasm_i32x4_shuffle(x, x, 1, 0, 3, 2);
    v128_t yy = wasm_i32x4_shuffle(y, y, 1, 0, 3, 2);
    v128_t zz = wasm_i32x4_shuffle(z, z, 1, 0, 3, 2);
    v128_t near_xy = wasm_f32x4_pmax(wasm_f32x4_pmin(x, xx), wasm_f32x4_pmin(y, yy));
    v128_t far_xy = wasm_f32x4_pmin(wasm_f32x4_pmax(x, xx), wasm_f32x4_pmax(y, yy));
    v128_t near_z = wasm_f32x4_pmax(wasm_f32x4_pmin(z, zz), wasm_f32x4_splat(ray.near));
    v128_t far_z = wasm_f32x4_pmin(wasm_f32x4_pmax(z, zz), wasm_f32x4_splat(ray.far));
    v128_t enter = wasm_f32x4_pmax(near_xy, near_z);
    v128_t exit = wasm_f32x4_pmin(far_xy, far_z);
    v128_t hit = wasm_f32x4_le(enter, wasm_f32x4_mul(exit, wasm_f32x4_splat(1.000001f)));
    v128_t distance = wasm_v128_bitselect(enter, wasm_f32x4_splat(-1.0f), hit);
    *a = wasm_f32x4_extract_lane(distance, 0);
    *b = wasm_f32x4_extract_lane(distance, 2);
}
#endif
