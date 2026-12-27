#include "sprite.h"
#include "../screen.h"
#include <stdlib.h>

enum { SLOTS = 256, PIXELS = 16777216 };
static Sprite slots[SLOTS];
static int64_t generation = 1;
static int used;

Sprite* sprite_lookup(int64_t handle) {
    if (handle <= 0)
        return NULL;
    Sprite* s = slots + handle % SLOTS;
    return s->handle == handle ? s : NULL;
}

static int valid(int w, int h) {
    return w > 0 && h > 0 && w <= 8192 && h <= 8192 && w * h <= PIXELS - used;
}

int64_t sprite_adopt(uint8_t* pixels, int w, int h) {
    if (!valid(w, h) || !pixels || generation >= INT64_MAX / SLOTS)
        return 0;
    for (int i = 0; i < SLOTS; i++) {
        if (slots[i].handle)
            continue;
        slots[i] = (Sprite){generation++ * SLOTS + i, w, h, pixels};
        used += w * h;
        return slots[i].handle;
    }
    return 0;
}

int64_t tenon_screen_sheet(int32_t w, int32_t h) {
    if (!valid(w, h))
        return 0;
    uint8_t* pixels = calloc((size_t)w * h, 4);
    int64_t handle = sprite_adopt(pixels, w, h);
    if (!handle)
        free(pixels);
    return handle;
}

int32_t tenon_screen_dimension(int64_t handle, int32_t axis) {
    const Sprite* s = sprite_lookup(handle);
    return s && (unsigned)axis < 2 ? (axis == 0 ? s->width : s->height) : 0;
}

int32_t tenon_screen_texel(int64_t handle, int32_t x, int32_t y, int32_t color, int32_t alpha) {
    const Sprite* s = sprite_lookup(handle);
    if (!s || (unsigned)x >= s->width || (unsigned)y >= s->height || (unsigned)alpha > 255)
        return 0;
    uint8_t* p = s->pixels + (y * s->width + x) * 4;
    p[0] = (uint32_t)color >> 16;
    p[1] = (uint32_t)color >> 8;
    p[2] = color;
    p[3] = alpha;
    return 1;
}

void tenon_screen_dispose(int64_t handle) {
    Sprite* s = sprite_lookup(handle);
    if (!s)
        return;
    used -= s->width * s->height;
    free(s->pixels);
    *s = (Sprite){0};
}
