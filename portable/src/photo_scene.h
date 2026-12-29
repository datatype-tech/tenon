#ifndef TENON_PORT_PHOTO_SCENE_H
#define TENON_PORT_PHOTO_SCENE_H
#include "visibility.h"

typedef struct {
    V3 lo;
    int first;
    V3 hi;
    int count;
} PhotoNode;
typedef struct {
    const Point* points;
    const Face* faces;
    int count;
    PhotoNode* nodes;
    int* ids;
    int nodes_used, depth, leaf;
} PhotoMesh;

typedef struct {
    V3 start, dir;
    float near, far, threshold;
    bool skip_water;
} PhotoRay;
typedef struct {
    float t, u, v;
    int id;
    float alpha;
} PhotoHit;
typedef struct {
    Paint paint;
    V3 p, normal, geometric;
    float ao, opacity;
    bool entering;
} PhotoSurface;
typedef struct {
    V3 beauty, normal, base;
    float depth;
} PhotoPixel;
typedef struct {
    PhotoMesh mesh;
    PhotoPixel* raw;
    uint32_t* pixels;
    float exposure, focus, aperture;
    int samples;
} Photo;

static inline float component(V3 p, int k) {
    return k == 0 ? p.x : k == 1 ? p.y : p.z;
}
static inline uint32_t photo_hash(uint32_t x) {
    x = (x ^ (x >> 16)) * 0x7feb352du;
    x = (x ^ (x >> 15)) * 0x846ca68bu;
    return x ^ (x >> 16);
}
PhotoMesh port_photo_mesh(void);
bool photo_build(PhotoMesh* mesh);
bool photo_refit_node(PhotoMesh* mesh, int index);
bool photo_refit(PhotoMesh* mesh);
bool photo_cast(const PhotoMesh* mesh, PhotoRay ray, PhotoHit* hit);
PhotoSurface photo_surface(const PhotoMesh* mesh, PhotoRay ray, PhotoHit hit, float footprint);
PhotoPixel photo_sample(const Photo* image, int x, int y);
uint32_t photo_finish(const Photo* image, int x, int y, bool filter);
#endif
