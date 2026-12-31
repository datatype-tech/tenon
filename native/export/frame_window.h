#ifndef TENON_EXPORT_FRAME_WINDOW_H
#define TENON_EXPORT_FRAME_WINDOW_H

#include <stdint.h>

enum { SIDE = 8 };

typedef struct {
    double x, y, xx, yy, xy;
    unsigned distance, changed, squared, peak, delta;
} Window;

#if defined(__SSE2__) && defined(__has_builtin)
#if __has_builtin(__builtin_shufflevector)
#define TENON_FRAME_SSE2
#endif
#endif

#ifdef TENON_FRAME_SSE2
#include <emmintrin.h>
#include <string.h>

/** A full 8x8 block fits 32-bit squared differences and 16-bit temporal lanes.
 * Each lane in delta accumulates 24 absolute differences of at most 510.
 */
typedef struct {
    __m128d x, y, xx, yy, xy;
    __m128i peak, changed, squared, delta, distance;
} Batch;

/** Multiply R, G, B and zero by the Rec.709 weights in parallel. */
static inline __m128d pair_luma(__m128i pixels) {
    const __m128i coefficients = _mm_set_epi16(0, 722, 7152, 2126, 0, 722, 7152, 2126);
    __m128i rg_b = _mm_madd_epi16(pixels, coefficients);
    __m128i sums = _mm_add_epi32(rg_b, _mm_srli_si128(rg_b, 4));
    return _mm_cvtepi32_pd(_mm_shuffle_epi32(sums, _MM_SHUFFLE(2, 0, 2, 0)));
}

static inline __m128i pair_stats(__m128i a, __m128i b, Batch* t) {
    __m128d x = pair_luma(a), y = pair_luma(b);
    t->x = _mm_add_pd(t->x, x);
    t->y = _mm_add_pd(t->y, y);
    t->xx = _mm_add_pd(t->xx, _mm_mul_pd(x, x));
    t->yy = _mm_add_pd(t->yy, _mm_mul_pd(y, y));
    t->xy = _mm_add_pd(t->xy, _mm_mul_pd(x, y));
    __m128i d = _mm_sub_epi16(a, b);
    t->squared = _mm_add_epi32(t->squared, _mm_madd_epi16(d, d));
    return d;
}

/** Update the compact RGB16 history without reading beyond the last pixel. */
static inline void update_row(__m128i d, int16_t* history, Batch* t) {
    __m128i prev;
    memcpy(&prev, history, 16);
    __m128i gap = _mm_sub_epi16(d, prev);
    __m128i delta = _mm_max_epi16(gap, _mm_sub_epi16(_mm_setzero_si128(), gap));
    t->delta = _mm_add_epi16(t->delta, delta);
    memcpy(history, &d, 16);
}

static inline unsigned reduce32(__m128i x) {
    x = _mm_add_epi32(x, _mm_srli_si128(x, 8));
    return (unsigned)_mm_cvtsi128_si32(_mm_add_epi32(x, _mm_srli_si128(x, 4)));
}
static inline double reduce64(__m128d d) {
    return _mm_cvtsd_f64(_mm_add_sd(d, _mm_unpackhi_pd(d, d)));
}

/** Process eight adjacent pixels per row. The three 8-word stores exclude all alpha lanes. */
static void complete_block(const uint8_t* a, const uint8_t* b, int stride, int16_t* prev, int pitch,
                           Window* w) {
    _Static_assert(SIDE == 8, "SSE2 scoring requires 8 by 8 blocks");
    Batch t = {0};
    const __m128i zero = _mm_setzero_si128(), mask = _mm_set1_epi32(0x00ffffff);
    /** A matching block has exact SSIM 1. Reuse zero moments, but still account
     * for the residual from a previous non-matching frame and clear that history.
     */
    int row = 0;
    while (row < SIDE && !memcmp(a + row * stride, b + row * stride, 4 * SIDE))
        ++row;
    if (row == SIDE) {
        for (row = 0; row < SIDE; ++row)
            for (int i = 0; i < SIDE * 3; i += 8)
                update_row(zero, prev + row * pitch + i, &t);
        w->delta = reduce32(_mm_madd_epi16(t.delta, _mm_set1_epi16(1)));
        return;
    }
    for (row = 0; row < SIDE; ++row) {
        __m128i d[4];
        for (int half = 0; half < 2; ++half) {
            __m128i u, v;
            memcpy(&u, a + stride * row + 16 * half, 16);
            memcpy(&v, b + stride * row + 16 * half, 16);
            u = _mm_and_si128(u, mask);
            v = _mm_and_si128(v, mask);
            __m128i diff = _mm_sub_epi8(_mm_max_epu8(u, v), _mm_min_epu8(u, v));
            t.peak = _mm_max_epu8(t.peak, diff);
            t.changed = _mm_sub_epi32(t.changed, _mm_cmpeq_epi32(u, v));
            t.distance = _mm_add_epi32(t.distance, _mm_sad_epu8(u, v));
            d[half * 2] = pair_stats(_mm_unpacklo_epi8(u, zero), _mm_unpacklo_epi8(v, zero), &t);
            d[half * 2 + 1] =
                pair_stats(_mm_unpackhi_epi8(u, zero), _mm_unpackhi_epi8(v, zero), &t);
        }
        /** Compact four RGBA pairs into 24 words using the six RGB lanes of each pair. */
        typedef int16_t Words __attribute__((vector_size(16)));
        int16_t* p = prev + row * pitch;
        update_row(
            (__m128i)__builtin_shufflevector((Words)d[0], (Words)d[1], 0, 1, 2, 4, 5, 6, 8, 9), p,
            &t);
        update_row(
            (__m128i)__builtin_shufflevector((Words)d[1], (Words)d[2], 2, 4, 5, 6, 8, 9, 10, 12),
            p + 8, &t);
        update_row(
            (__m128i)__builtin_shufflevector((Words)d[2], (Words)d[3], 5, 6, 8, 9, 10, 12, 13, 14),
            p + 16, &t);
    }
    __m128i peak = _mm_max_epu8(t.peak, _mm_srli_si128(t.peak, 8));
    peak = _mm_max_epu8(peak, _mm_srli_si128(peak, 4));
    peak = _mm_max_epu8(peak, _mm_srli_si128(peak, 2));
    peak = _mm_max_epu8(peak, _mm_srli_si128(peak, 1));
    w->peak = (unsigned)_mm_cvtsi128_si32(peak) & 255;
    w->changed = 64 - reduce32(t.changed);
    w->distance = reduce32(t.distance);
    w->squared = reduce32(t.squared);
    w->delta = reduce32(_mm_madd_epi16(t.delta, _mm_set1_epi16(1)));
    w->x = reduce64(t.x);
    w->y = reduce64(t.y);
    w->xx = reduce64(t.xx);
    w->yy = reduce64(t.yy);
    w->xy = reduce64(t.xy);
}
#endif
#endif
