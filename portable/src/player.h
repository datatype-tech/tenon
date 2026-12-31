#ifndef TENON_PLAYER_H
#define TENON_PLAYER_H
#include "portable.h"
#include "resources.h"
#include <stdbool.h>
#include <stdlib.h>
#include <string.h>

enum {
    LEFT_KEY = 1,
    RIGHT_KEY = 2,
    UP_KEY = 4,
    DOWN_KEY = 8,
    JUMP = 16,
    FIRE = 32,
    DASH = 64,
    GUARD = 128,
    ACCEPT = 256,
    PAUSE_KEY = 512,
    RESTART = 1024,
    MUTE_KEY = 2048,
    BACK_KEY = 4096,
    NEXT_KEY = 8192,
    SETTINGS = 16384,
    PRESS = 32768,
    RELEASE = 65536,
    EXIT_KEY = 131072,
    PICTURE_KEY = 262144,
    AIM_UP = 524288,
    AIM_DOWN = 1048576,
    UP_JUMP = 2097152,
    SLIDE_LEFT = 4194304,
    SLIDE_RIGHT = 8388608,
    REVERSE_TAB = 1 << 28,
    HUD_ACCEPT = 1 << 29
};
enum {
    WIDTH,
    HEIGHT,
    DEMO,
    ENGLISH,
    HIDE_UI,
    INTRO,
    WIND,
    WEATHER,
    LOD,
    MUTE,
    OPEN_SETTINGS,
    RECORD,
    REPLAY,
    SAVES,
    EFFECTS,
    OFFLINE,
    WAVE_OUT,
    SPEAKERS,
    NO_AUDIO,
    RESUME,
    RESUME_TICK,
    DETAIL_PX,
    RAY_WIDTH,
    ANTIALIAS,
    FILTER,
    FILTER_GAIN,
    ANISOTROPY,
    OPTIONS
};
typedef struct {
    int width, height;
    uint32_t* pixels;
    float* depth;
    bool hardware, overlay;
} Surface;
extern Surface screen;

static inline int low(int a, int b) {
    return a < b ? a : b;
}
static inline int high(int a, int b) {
    return a > b ? a : b;
}
static inline uint32_t blend(uint32_t a, uint32_t b, unsigned alpha) {
    unsigned x = alpha + (alpha >> 7);
    const unsigned rb = 0xff00ff, g = 0xff00;
    unsigned r = ((a & rb) * (256 - x) + (b & rb) * x) >> 8;
    unsigned y = ((a & g) * (256 - x) + (b & g) * x) >> 8;
    unsigned amount = (((a >> 24) * (256 - x) + 255 * x + 128) >> 8);
    return (amount << 24) | (r & rb) | (y & g);
}

void port_free_geometry(void);
void port_free_fonts(void);
int port_default_width(void);
void port_defaults(int32_t* options);
bool port_surface(int width, int height);
bool port_resize(int width, int height);
void port_release(void);
#endif
