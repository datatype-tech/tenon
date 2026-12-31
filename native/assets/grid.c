#include "mipstream.h"

static int digit(char c) {
    if (c >= '0' && c <= '9')
        return c - '0';
    if (c >= 'a' && c <= 'f')
        return c - 'a' + 10;
    if (c >= 'A' && c <= 'F')
        return c - 'A' + 10;
    return -1;
}

/** Parse one hex byte. Check the full input size before entering this loop. */
static int channel(const char* src) {
    const int hi = digit(src[0]), lo = digit(src[1]);
    return hi < 0 || lo < 0 ? -1 : 16 * hi + lo;
}

/** Reserve both planes together. Unpublished writes outside the used span are ignored on error.
 * @param side Texels per side, matching the number of cells.
 * @param data Hex sRGB triplets followed by optional linear roughness and metallic per texel.
 * @return One when all planes are ready for the regular mip generator.
 */
static int32_t grid(int64_t id, int32_t material, int32_t side, const char* data, bool layered) {
    Atlas* a = get_atlas(id);
    if (!a || !data || (unsigned)material >= MAX_MATERIALS || a->pending || a->written ||
        side < 8 || side > 256 || (side & (side - 1)))
        return 0;
    const uint32_t planes = layered ? 2 : 1;
    for (uint32_t slot = 0; slot < planes; ++slot)
        if (a->maps[material][slot].width || (a->pool && a->pool->links[material][slot]))
            return 0;
    const uint32_t n = (uint32_t)side, count = n * n, stride = layered ? 10 : 6;
    if (strlen(data) != count * stride)
        return 0;
    const uint32_t span = (uint32_t)mip_size(n, n);
    if (!atlas_reserve(a, span * planes))
        return 0;
    for (uint32_t i = 0; i < count; ++i, data += stride) {
        const int r = channel(data), g = channel(data + 2), b = channel(data + 4);
        if (r < 0 || g < 0 || b < 0)
            return 0;
        a->pixels[a->count + i] = 0xff000000u | (uint32_t)r | (uint32_t)g << 8 | (uint32_t)b << 16;
        if (layered) {
            const int rough = channel(data + 6), metal = channel(data + 8);
            if (rough < 0 || metal < 0)
                return 0;
            a->pixels[a->count + span + i] =
                0xff0000ffu | (uint32_t)rough << 8 | (uint32_t)metal << 16;
        }
    }
    const uint32_t clamp_axes = 1u | (1u << 2);
    for (uint32_t slot = 0; slot < planes; ++slot) {
        Texture* t = &a->maps[material][slot];
        *t = (Texture){a->count, n, n, (t->flags & MAP_ALPHA) | clamp_axes};
        a->queue[a->pending++] = (DecodedImage){a->count, n, n, span, slot == 0};
        a->count += span;
    }
    atlas_changed(a);
    return 1;
}

int32_t tenon_texture_grid(int64_t id, int32_t material, int32_t side, const char* rgb) {
    return grid(id, material, side, rgb, false);
}

int32_t tenon_texture_layers(int64_t id, int32_t material, int32_t side, const char* data) {
    return grid(id, material, side, data, true);
}
