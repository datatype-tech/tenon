#ifndef TENON_FONT_DATA_H
#define TENON_FONT_DATA_H
#include <stddef.h>
#include <stdint.h>

static inline uint32_t font_u32(const uint8_t* p) {
    return ((uint32_t)p[0] << 24) | ((uint32_t)p[1] << 16) | ((uint32_t)p[2] << 8) | p[3];
}

/** Project fonts are trusted release assets. Catch truncated sfnt files and
 * broken collection offsets before handing the first face to stb_truetype. */
static inline int font_offset(const uint8_t* data, size_t n) {
    if (!data || n < 16)
        return -1;
    size_t off = 0;
    if (font_u32(data) == 0x74746366) {
        if (!font_u32(data + 8))
            return -1;
        off = font_u32(data + 12);
        if (off > n - 12)
            return -1;
    }
    const uint8_t* face = data + off;
    uint32_t tag = font_u32(face);
    if (tag != 0x00010000 && tag != 0x4f54544f && tag != 0x74727565)
        return -1;
    unsigned tables = face[4] * 256 + face[5];
    if (!tables || tables > (n - off - 12) / 16)
        return -1;
    for (unsigned i = 0; i < tables; i++) {
        const uint8_t* table = face + 12 + 16 * i;
        size_t start = font_u32(table + 8), bytes = font_u32(table + 12);
        if (start > n || bytes > n - start)
            return -1;
    }
    return (int)off;
}
#endif
