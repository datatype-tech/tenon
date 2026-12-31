#include "atlas.h"
#include "regions.h"
#include "../api.h"
#include <math.h>
#include <stdlib.h>
#include <string.h>

#ifdef TENON_PORTABLE
#include "resources.h"
#define STBI_NO_STDIO
#endif
#define STB_IMAGE_STATIC
#define STB_IMAGE_IMPLEMENTATION
#include <stb_image.h>

bool tvt_inflate(const uint8_t* src, uint32_t length, uint32_t* pixels, uint32_t count) {
    int bytes = (int)(count * 4);
    return stbi_zlib_decode_buffer((char*)pixels, bytes, (const char*)src, (int)length) == bytes;
}

#ifndef TENON_PORTABLE
/**
 * Integrate a snapshot texture into the constant material of a distant cell.
 * @param srgb Decode color channels before averaging. Scalar maps and alpha are linear.
 * @param mean Output linear RGBA values.
 */
int tenon_proxy_mean(const char* path, int srgb, float* mean) {
    int w, h, n;
    if (!path || !mean || !stbi_info(path, &w, &h, &n) || w <= 0 || h <= 0 ||
        (int64_t)w * h > MAX_TEXELS)
        return 0;
    uint8_t* rgba = stbi_load(path, &w, &h, &n, 4);
    if (!rgba)
        return 0;
    uint32_t bins[4][256] = {{0}};
    size_t pixels = (size_t)w * h;
    for (size_t i = 0; i < pixels; i++)
        for (unsigned k = 0; k < 4; ++k)
            bins[k][rgba[i * 4 + k]]++;
    stbi_image_free(rgba);
    for (unsigned k = 0; k < 4; ++k) {
        double value = 0;
        for (unsigned i = 0; i < 256; ++i) {
            double v = i / 255.0;
            if (k != 3 && srgb)
                v = v <= 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4);
            value += v * bins[k][i];
        }
        mean[k] = (float)(value / pixels);
    }
    return 1;
}

static int32_t image_info(const char* path, int index) {
    int data[3];
    return stbi_info(path, &data[0], &data[1], &data[2]) ? data[index] : 0;
}

int32_t tenon_stb_width(const char* path) {
    return image_info(path, 0);
}

int32_t tenon_stb_height(const char* path) {
    return image_info(path, 1);
}

int32_t tenon_stb_channels(const char* path) {
    return image_info(path, 2);
}

int32_t tenon_stb_is_hdr(const char* path) {
    return stbi_is_hdr(path);
}

#endif
bool decode_bitmap(Atlas* atlas, Texture* out, const char* path, const uint8_t* bytes, int length,
                   bool srgb) {
    int w, h, n;
    if (path) {
        bytes = region_data(path, &length);
        if (bytes)
            path = NULL;
    }
#ifdef TENON_PORTABLE
    if (path)
        bytes = port_asset(path, &length);
    int ok = bytes && stbi_info_from_memory(bytes, length, &w, &h, &n);
#else
    int ok = path ? stbi_info(path, &w, &h, &n) : stbi_info_from_memory(bytes, length, &w, &h, &n);
#endif
    if (!ok || w <= 0 || h <= 0 || (int64_t)w * h > MAX_TEXELS - atlas->count)
        return false;
    size_t size_needed = mip_size(w, h);
    if (size_needed > MAX_TEXELS - atlas->count || atlas->pending >= MAX_MATERIALS * MAP_COUNT)
        return false;
    int width = w, height = h;
    uint8_t* pixels =
#ifndef TENON_PORTABLE
        path ? stbi_load(path, &w, &h, &n, 4) :
#endif
             stbi_load_from_memory(bytes, length, &w, &h, &n, 4);
    if (!pixels || width != w || height != h) {
        stbi_image_free(pixels);
        return false;
    }
    uint32_t end = atlas->count + (uint32_t)size_needed;
    if (!atlas_reserve(atlas, (uint32_t)size_needed)) {
        stbi_image_free(pixels);
        return false;
    }
    memcpy(atlas->pixels + atlas->count, pixels, 4u * w * h);
    stbi_image_free(pixels);
    atlas->queue[atlas->pending++] =
        (DecodedImage){atlas->count, (uint32_t)w, (uint32_t)h, (uint32_t)size_needed, srgb};
    *out = (Texture){atlas->count, (uint32_t)w, (uint32_t)h, 0};
    atlas->count = end;
    return true;
}

int32_t tenon_texture_dome(int64_t id, const char* path, double yaw, double ev) {
    Atlas* a = get_atlas(id);
    if (!a || !path || !*path || a->pending || !(yaw >= -36000 && yaw <= 36000) ||
        !(ev >= -16 && ev <= 16))
        return 0;
    const uint64_t serial = region_serial(path);
    if (serial && reuse_dome(a, serial, yaw, ev))
        return 1;
    int w, h, channels, length = 0;
    const uint8_t* bytes = region_data(path, &length);
#ifdef TENON_PORTABLE
    if (!bytes)
        bytes = port_asset(path, &length);
    if (!bytes)
        return 0;
#else
    if (!bytes && (!stbi_is_hdr(path) || !stbi_info(path, &w, &h, &channels)))
        return 0;
#endif
    if (bytes && (!stbi_is_hdr_from_memory(bytes, length) ||
                  !stbi_info_from_memory(bytes, length, &w, &h, &channels)))
        return 0;
    if (w < 4 || w > 4096 || h != w / 2 || w % 2 || (int64_t)w * h > MAX_TEXELS - a->count)
        return 0;
    int width = w, height = h;
    float* rgb =
#ifndef TENON_PORTABLE
        !bytes ? stbi_loadf(path, &w, &h, &channels, 3) :
#endif
               stbi_loadf_from_memory(bytes, length, &w, &h, &channels, 3);
    bool ok = rgb && w == width && h == height && bake_dome(a, rgb, w, h, yaw, ev);
    if (ok)
        a->dome_serial = serial;
    stbi_image_free(rgb);
    return ok;
}

#include "sprite.h"
#include "../screen.h"

int64_t tenon_screen_image(const char* path) {
    if (!path || !*path)
        return 0;
    int w, h, n;
#ifdef TENON_PORTABLE
    int length;
    const uint8_t* bytes = port_asset(path, &length);
    int ok = bytes && stbi_info_from_memory(bytes, length, &w, &h, &n);
#else
    int ok = stbi_info(path, &w, &h, &n);
#endif
    if (!ok || w <= 0 || h <= 0 || w > 8192 || h > 8192 || (int64_t)w * h > 16777216)
        return 0;
    int width = w, height = h;
#ifdef TENON_PORTABLE
    uint8_t* pixels = stbi_load_from_memory(bytes, length, &w, &h, &n, 4);
#else
    uint8_t* pixels = stbi_load(path, &w, &h, &n, 4);
#endif
    int64_t result = pixels && w == width && h == height ? sprite_adopt(pixels, w, h) : 0;
    if (!result)
        stbi_image_free(pixels);
    return result;
}

#ifndef TENON_PORTABLE
uint8_t* tenon_capture_decode(const uint8_t* data, int bytes, int width, int height) {
    int w, h, n;
    if (bytes < 33 || memcmp(data, "\x89PNG\r\n\x1a\n", 8) ||
        !stbi_info_from_memory(data, bytes, &w, &h, &n) || w != width || h != height)
        return NULL;
    uint8_t* rgba = stbi_load_from_memory(data, bytes, &w, &h, &n, 4);
    if (w != width || h != height) {
        stbi_image_free(rgba);
        return NULL;
    }
    return rgba;
}
#endif
