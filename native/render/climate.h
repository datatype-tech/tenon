#ifndef TENON_CLIMATE_H
#define TENON_CLIMATE_H
#include <stdint.h>

enum { MAX_WATER = 32, MAX_WAKES = 8 };

typedef struct {
    int32_t object, kind;
    double level, flow, foam, impact, tint[3], attenuation[3];
} Fluid;

typedef struct {
    int32_t object;
    double x, z, dx, dz, scale, power;
} Wake;

typedef struct {
    int32_t active;
    unsigned colors, count, wakes;
    double time, speed, rain, cover, flash, density, fog_start, stars, fill;
    double color[6][3];
    Fluid water[MAX_WATER];
    Wake wake[MAX_WAKES];
} Climate;

#endif
