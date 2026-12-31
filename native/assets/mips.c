#include "atlas.h"

static uint32_t half(uint32_t n) {
    return n > 1 ? (n + 1) / 2 : 1;
}

size_t mip_size(uint32_t w, uint32_t h) {
    size_t total = 1;
    while (w > 1 || h > 1) {
        total += (size_t)w * h;
        w = half(w);
        h = half(h);
    }
    return total;
}

/** Queue access for the Bid mip generator. */
static const DecodedImage* last(const Atlas* a) {
    return a && a->pending ? a->queue + a->pending - 1 : NULL;
}

int32_t tenon_texture_pending(int64_t id, int32_t field) {
    const Atlas* a = get_atlas(id);
    const DecodedImage* t = last(a);
    if (!t)
        return a ? 0 : -1;
    return (int32_t)(field == 0 ? t->width : field == 1 ? t->height : t->srgb);
}

int64_t tenon_texture_read(int64_t id, int32_t index) {
    const Atlas* a = get_atlas(id);
    const DecodedImage* t = last(a);
    if (!t || (unsigned)index >= t->width * t->height + a->written)
        return -1;
    return a->pixels[t->offset + index];
}

int32_t tenon_texture_write(int64_t id, int32_t index, int64_t value) {
    Atlas* a = get_atlas(id);
    const DecodedImage* t = last(a);
    if (!t || (unsigned)index != t->width * t->height + a->written || value < 0 ||
        value > UINT32_MAX)
        return 0;
    if (t->offset + (unsigned)index >= a->count || (unsigned)index >= t->size)
        return 0;
    a->pixels[t->offset + index] = (uint32_t)value;
    ++a->written;
    return 1;
}

int32_t tenon_texture_commit(int64_t id) {
    Atlas* a = get_atlas(id);
    const DecodedImage* t = last(a);
    if (!t || t->width * t->height + a->written != t->size)
        return 0;
    --a->pending;
    a->written = 0;
    return 1;
}

#include <math.h>

/** Fast path for decoded textures on live players. Keep rounding and odd-edge
 * replication identical to engine/assets/mipmaps.bid. All storage is per call. */
static unsigned filter_pixel(uint32_t a, uint32_t b, uint32_t c, uint32_t d, const double* lut) {
    unsigned result = 0;
    for (int shift = 0; shift <= 24; shift += 8) {
        unsigned r = (a >> shift) & 255u, s = (b >> shift) & 255u;
        unsigned t = (c >> shift) & 255u, u = (d >> shift) & 255u;
        unsigned value = (r + s + t + u + 2) / 4;
        if (lut && shift < 24) {
            double x = (lut[r] + lut[s] + lut[t] + lut[u]) * 0.25;
            double y = x <= .0031308 ? x * 12.92 : 1.055 * pow(x, 1.0 / 2.4) - .055;
            value = (unsigned)(y * 255.0 + .5);
        }
        result |= value << shift;
    }
    return result;
}

static void filter_levels(uint32_t* src, unsigned w, unsigned h, const double* lut) {
    while (w > 1 || h > 1) {
        uint32_t* out = src + w * h;
        for (unsigned y = 0; y < h; y += 2) {
            unsigned dy = y + 1 < h ? w : 0;
            for (unsigned x = 0; x < w; x += 2) {
                unsigned i = y * w + x, j = i + (x + 1 < w);
                *out++ = filter_pixel(src[i], src[j], src[i + dy], src[j + dy], lut);
            }
        }
        src += w * h;
        w = half(w);
        h = half(h);
    }
}

void atlas_filter(Atlas* a) {
    double lut[256];
    for (int i = 0; i < 256; ++i) {
        double x = i / 255.0;
        lut[i] = x <= .04045 ? x / 12.92 : pow((x + .055) / 1.055, 2.4);
    }
    while (a->pending) {
        const DecodedImage* t = last(a);
        filter_levels(a->pixels + t->offset, t->width, t->height, t->srgb ? lut : NULL);
        --a->pending;
    }
}

#ifndef TENON_PORTABLE
/** The offline packer owns a dedicated atlas until its last mip is compressed. */
const uint32_t* tenon_texture_chain(int64_t id, uint32_t dims[2]) {
    Atlas* a = get_atlas(id);
    if (!a || a->written || a->pending != 1 || !dims || a->queue[0].offset)
        return NULL;
    dims[0] = a->queue[0].width;
    dims[1] = a->queue[0].height;
    atlas_filter(a);
    return a->pixels;
}
#endif

int32_t tenon_texture_filter(int64_t id) {
    Atlas* a = get_atlas(id);
    if (!a || a->written)
        return 0;
    if (!a->pending)
        return 1;
#if defined(TENON_NATIVE_PREVIEW) || defined(TENON_PORTABLE)
    atlas_filter(a);
    return 1;
#else
    return 2;
#endif
}
