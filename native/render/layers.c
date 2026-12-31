#include "layers.h"
#include <stdlib.h>
#include <string.h>

static bool reserve(HudQueue* q, uint32_t words) {
    if (words > HUD_WORDS)
        return false;
    if (words <= q->capacity)
        return true;
    uint32_t capacity = q->capacity ? q->capacity : 4096;
    while (capacity < words)
        capacity *= 2;
    uint32_t* data = realloc(q->data, capacity * sizeof(*data));
    if (!data)
        return false;
    q->data = data;
    q->capacity = capacity;
    return true;
}

void hud_free(HudQueue* q) {
    free(q->data);
    free(q->tail);
    *q = (HudQueue){0};
}

bool hud_reset(HudQueue* q, unsigned width, unsigned height) {
    q->recording = q->composed = q->dirty = false;
    if (!width || !height || width > 32768 || height > 32768)
        return false;
    uint32_t cols = (width + HUD_TILE - 1) / HUD_TILE;
    uint32_t tiles = cols * ((height + HUD_TILE - 1) / HUD_TILE);
    if (!reserve(q, tiles))
        return false;
    if (q->tiles != tiles) {
        uint32_t* tail = realloc(q->tail, tiles * sizeof(*tail));
        if (!tail)
            return false;
        q->tail = tail;
    }
    q->columns = cols;
    q->width = width;
    q->height = height;
    q->tiles = q->size = tiles;
    q->draws = 0;
    q->recording = true;
    memset(q->data, 0, tiles * sizeof(*q->data));
    return true;
}

static uint32_t pack(unsigned x, unsigned y) {
    return x | (y << 16);
}

/** Reserve a whole primitive before linking it. A failed reservation leaves earlier
 * draws untouched so the host can replay them and continue with the rejected draw. */
uint32_t* hud_add(HudQueue* q, int x0, int y0, int x1, int y1, int kind, uint32_t argb) {
    if (!q || !q->recording || (unsigned)kind > HUD_BITMAP || x0 < 0 || x0 >= x1 || y0 < 0 ||
        y0 >= y1 || (unsigned)x1 > q->width || (unsigned)y1 > q->height || q->draws >= 16384)
        return NULL;
    uint32_t left = x0 / HUD_TILE, top = y0 / HUD_TILE;
    uint32_t right = (x1 - 1) / HUD_TILE, bottom = (y1 - 1) / HUD_TILE;
    uint32_t count = (uint32_t)(x1 - x0) * (y1 - y0);
    uint32_t extra = kind == HUD_SOLID ? 0 : kind == HUD_GLYPH ? (count + 3) / 4 : count;
    uint32_t cmd = q->size;
    uint32_t link = cmd + 5 + extra;
    uint32_t end = link + 2 * (1 + right - left) * (1 + bottom - top);
    if (!reserve(q, end))
        return NULL;
    uint32_t* d = q->data;
    d[cmd] = pack(x0, y0);
    d[cmd + 1] = pack(x1, y1);
    d[cmd + 2] = argb;
    d[cmd + 3] = kind;
    d[cmd + 4] = end;
    for (uint32_t y = top; y <= bottom; ++y) {
        for (uint32_t x = left; x <= right; ++x) {
            uint32_t tile = y * q->columns + x;
            d[d[tile] ? q->tail[tile] : tile] = link;
            d[link] = cmd;
            q->tail[tile] = link + 1;
            d[link + 1] = 0;
            link += 2;
        }
    }
    q->size = end;
    q->draws++;
    q->dirty = true;
    if (extra)
        memset(d + cmd + 5, 0, extra * sizeof(*d));
    return d + cmd + 5;
}

/** Preserve per-layer integer rounding, including draws that share a translucent edge. */
void hud_replay(const HudQueue* q, uint8_t* pixels, uint8_t* alpha) {
    const uint32_t* d = q->data;
    for (uint32_t i = q->tiles; i < q->size; i = d[i + 4]) {
        unsigned x0 = d[i] & 65535, y0 = d[i] >> 16;
        unsigned x1 = d[i + 1] & 65535, y1 = d[i + 1] >> 16;
        unsigned kind = d[i + 3], j = 0;
        for (unsigned y = y0; y < y1; ++y) {
            size_t offset = (size_t)y * q->width + x0;
            for (unsigned x = x0; x < x1; ++x, ++j, ++offset) {
                uint32_t rgb = kind == HUD_BITMAP ? d[i + 5 + j] : d[i + 2];
                unsigned a = rgb >> 24;
                if (kind == HUD_GLYPH)
                    a = (d[i + 5 + j / 4] >> (8 * (j % 4))) & 255;
                unsigned b = 255 - a;
                if (alpha)
                    alpha[offset] = (uint8_t)(a + (alpha[offset] * b + 127) / 255);
                for (int k = 0; k < 3; ++k) {
                    uint8_t* dst = pixels + 3 * offset + k;
                    unsigned v = (rgb >> (16 - 8 * k)) & 255;
                    *dst = (uint8_t)((v * a + *dst * b + 127) / 255);
                }
            }
        }
    }
}
