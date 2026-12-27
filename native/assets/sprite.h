#ifndef TENON_SPRITE_H
#define TENON_SPRITE_H
#include <stdint.h>

typedef struct {
    int64_t handle;
    int width, height;
    uint8_t* pixels;
} Sprite;

Sprite* sprite_lookup(int64_t handle);
int64_t sprite_adopt(uint8_t* pixels, int width, int height);
#endif
