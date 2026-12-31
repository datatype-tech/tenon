#include "tiled.h"
#include <stdio.h>
#ifdef TENON_PORTABLE
#include "resources.h"
#endif
_Static_assert(sizeof(TvtHeader) == 32 && sizeof(TvtEntry) == 12, "TVT1 directory");

uint32_t tvt_check(uint32_t sum, const void* data, uint32_t size) {
    const unsigned char* src = data;
    uint32_t a = sum & 65535, b = sum >> 16;
    while (size) {
        uint32_t n = size > 5552 ? 5552 : size;
        size -= n;
        while (n--) {
            a += *src++;
            b += a;
        }
        a %= 65521;
        b %= 65521;
    }
    return a | (b << 16);
}

bool tvt_read(const TvtImage* img, uint32_t at, void* out, uint32_t len) {
    if (at > img->size || len > img->size - at)
        return false;
#ifdef TENON_PORTABLE
    memcpy(out, img->embedded + at, len);
    return true;
#else
    FILE* f = fopen(img->path, "rb");
    if (!f)
        return false;
    bool ok = !fseek(f, at, SEEK_SET) && fread(out, 1, len, f) == len;
    fclose(f);
    return ok;
#endif
}

int tvt_block(TvtImage* img, uint32_t level, uint32_t start, void* out, uint32_t len) {
    const TvtEntry e = img->entries[level];
    if (start % TVT_BLOCK || start >= e.length || len > TVT_BLOCK || len > e.length - start)
        return -1;
    if (img->h.magic == TVT_FULL)
        return tvt_read(img, e.offset + start, out, len) ? 1 : -1;
#ifdef TENON_PORTABLE
    uint32_t key = img->mips[level].key + start / TVT_BLOCK;
    if (level < img->h.root)
        return port_block_read(img->keys + key * 32, out, len);
#endif
    return -1;
}

bool tvt_decode(TvtImage* img, uint32_t i, const uint8_t* src) {
    const TvtEntry e = img->entries[i];
    if (tvt_check(1, src, e.length) != e.check)
        return false;
    uint32_t n = tvt_pixels(img, i);
    uint32_t* dst = malloc(n * 4);
    if (!dst || !tvt_inflate(src, e.length, dst, n)) {
        free(dst);
        return false;
    }
    img->mips[i].pixels = dst;
    return true;
}

static bool directory(TvtImage* img, bool srgb) {
    TvtHeader* h = &img->h;
    if (!tvt_read(img, 0, h, sizeof(*h)) || h->srgb != srgb || !h->width || h->width > 8192 ||
        !h->height || h->height > 8192 || !h->levels || h->levels > TVT_LEVELS ||
        h->root != (h->levels > 7 ? h->levels - 7 : 0) ||
        mip_size(h->width, h->height) > MAX_TEXELS)
        return false;
    if (h->magic == TVT_TILED || h->magic == TVT_BOOK)
        return tvt_tile_index(img);
    uint32_t bytes = h->levels * sizeof(TvtEntry);
    if (!tvt_read(img, sizeof(*h), img->entries, bytes) ||
        tvt_check(tvt_check(1, (const uint8_t*)h + 4, 24), img->entries, bytes) != h->check)
        return false;
    uint32_t w = h->width, height = h->height, cursor = sizeof(*h) + bytes, keys = 0;
    for (unsigned i = 0; i < h->levels; ++i) {
        const TvtEntry e = img->entries[i];
        uint32_t raw = w * height * 4;
        if (e.offset != cursor || e.length < 6 || e.length > raw + raw / 512 + 64 ||
            ((w == 1 && height == 1) != (i + 1 == h->levels)))
            return false;
        img->mips[i] = (TvtMip){w, height, keys, NULL};
        if (i < h->root)
            keys += (e.length + TVT_BLOCK - 1) / TVT_BLOCK;
        cursor += e.length;
        w = (w + 1) / 2;
        height = (height + 1) / 2;
    }
    if (cursor != h->length)
        return false;
    return tvt_tail(img, bytes, keys);
}

bool tvt_tail(TvtImage* img, uint32_t bytes, uint32_t keys) {
    const TvtHeader* h = &img->h;
    uint32_t cursor = sizeof(*h) + bytes;
    if (h->magic == TVT_FULL || h->magic == TVT_TILED) {
        if (img->size != h->length)
            return false;
        cursor = img->entries[h->root].offset;
    } else {
        uint32_t end = cursor + h->length - img->entries[h->root].offset;
        if ((h->magic != TVT_SPLIT && h->magic != TVT_BOOK) || !img->embedded ||
            end + keys * 32 != img->size)
            return false;
        img->keys = img->embedded + end;
    }
    img->level = h->root;
    for (unsigned i = h->root; i < h->levels; ++i) {
        uint32_t size = img->entries[i].length;
        uint8_t* data = malloc(size);
        bool ok = data && tvt_read(img, cursor, data, size) && tvt_decode(img, i, data);
        free(data);
        if (!ok)
            return false;
        cursor += size;
    }
    return true;
}

void tvt_close(TvtImage* img) {
    if (!img)
        return;
    for (unsigned i = 0; i < TVT_LEVELS; ++i)
        free(img->mips[i].pixels);
    tvt_tile_close(img->tiles);
    free(img->encoded);
    free(img->path);
    free(img);
}

TvtImage* tvt_open(const char* path, bool srgb) {
    TvtImage* img = calloc(1, sizeof(*img));
    if (!img)
        return NULL;
    img->path = malloc(strlen(path) + 1);
    if (!img->path)
        goto fail;
    strcpy(img->path, path);
#ifdef TENON_PORTABLE
    int size = 0;
    img->embedded = port_asset(path, &size);
    if (!img->embedded || size <= 0)
        goto fail;
    img->size = (uint32_t)size;
#else
    FILE* f = fopen(path, "rb");
    if (!f)
        goto fail;
    long len = fseek(f, 0, SEEK_END) ? -1 : ftell(f);
    fclose(f);
    if (len <= 0 || len > 256 * 1024 * 1024)
        goto fail;
    img->size = (uint32_t)len;
#endif
    if (directory(img, srgb))
        return img;
fail:
    tvt_close(img);
    return NULL;
}
