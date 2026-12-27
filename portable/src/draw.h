#ifndef TENON_DRAW_H
#define TENON_DRAW_H
#include "player.h"
#include "grade.h"
#include "assets/atlas.h"
#include <math.h>

typedef struct {
    float x, y, z;
} V3;
static inline V3 vec(float x, float y, float z) {
    return (V3){x, y, z};
}
static inline V3 add(V3 a, V3 b) {
    return vec(a.x + b.x, a.y + b.y, a.z + b.z);
}
static inline V3 sub(V3 a, V3 b) {
    return vec(a.x - b.x, a.y - b.y, a.z - b.z);
}
static inline V3 scale(V3 a, float b) {
    return vec(a.x * b, a.y * b, a.z * b);
}
static inline V3 multiply(V3 a, V3 b) {
    return vec(a.x * b.x, a.y * b.y, a.z * b.z);
}
static inline float dot(V3 a, V3 b) {
    return a.x * b.x + a.y * b.y + a.z * b.z;
}
static inline V3 cross(V3 a, V3 b) {
    return vec(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
}
static inline V3 unit(V3 a) {
    float length2 = dot(a, a);
    return length2 > 1e-16f ? scale(a, 1.0f / sqrtf(length2)) : vec(0, 0, 0);
}
static inline float clampf(float x, float a, float b) {
    return x < a ? a : x > b ? b : x;
}
static inline float sat(float t) {
    return clampf(t, 0, 1);
}
static inline V3 mix(V3 a, V3 b, float t) {
    return add(a, scale(sub(b, a), t));
}
static inline V3 rgb(uint32_t c) {
    return vec((c >> 16) & 255, (c >> 8) & 255, c & 255);
}
static inline uint32_t color(V3 a) {
    return 0xff000000u | ((unsigned)clampf(a.x, 0, 255) << 16) |
           ((unsigned)clampf(a.y, 0, 255) << 8) | (unsigned)clampf(a.z, 0, 255);
}
typedef struct {
    V3 position, normal;
    float u, v, u1, v1;
} Corner;
typedef struct {
    float x, y, z;
    V3 rgb, shadow, position;
    float u, v, u1, v1;
} Varying;
typedef struct {
    V3 base, emission;
    float metal, rough, scale;
    const Texture* texture;
    const Mapping* mapping;
} Paint;
typedef struct {
    V3 p, d, energy;
    float range2, spread, inner, outer, scatter;
    int kind;
} Lamp;
typedef struct {
    int object;
    float x, z, dx, dz, scale, power;
} Trail;
typedef struct {
    int object, kind;
    float level, flow, foam, impact;
    V3 tint, absorption;
} Liquid;
typedef struct {
    V3 eye, target, forward, right, up, top, horizon, ground, sun;
    float focal, wind, time, fog, flash, overcast;
    float aperture, focus, stars, daylight, fog_start;
    V3 solar;
    int mode;
    bool ortho, optics, blended, graded, filmic;
    TenonGrade grade;
    int transparent;
    int lights, waters, trails, materials, beams;
    Trail wake[8];
    Liquid water[128];
    Lamp light[MAX_LIGHTS];
    Paint paint[MAX_MATERIALS];
    const uint32_t* texels;
    int texel_count, atlas;
    Dome dome;
    BakedLight baked;
} PortView;
extern PortView view;
static inline bool pixel_lighting(void) { return view.filmic || view.baked.layout.width; }
extern const float port_near;
void port_begin_geometry(void);
int port_draw_geometry(void);
void port_draw_sky(void);
V3 port_background(V3 d);
void port_draw_beams(void);
bool port_grade(void);
bool port_defocus(void);
void port_lens_release(void);
void port_precipitation(void);
void port_shadow_begin(void);
V3 port_shadow_point(V3 p);
void port_shadow_triangle(const Corner* a, const Corner* b, const Corner* c, const Paint* paint);
V3 port_lit(const Paint* paint, V3 pos, V3 n, V3 eye, float ao, float visible);
V3 port_shadow_slope(V3 a, V3 b, V3 c);
float port_shade(V3 p, V3 slope);
Varying port_project(const Corner* v, int material, int water);
void port_triangle(Varying a, Varying b, Varying c, int material, int water, int top, int bottom);
V3 port_liquid(V3 p, V3 n, V3 ray, int object);
#endif
