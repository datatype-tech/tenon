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

// Storage and bounds only. Bid computes the filtered texels, including odd edges.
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
    if (!t || (unsigned)index != t->width * t->height + a->written ||
        value < 0 || value > UINT32_MAX)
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
