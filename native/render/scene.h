#ifndef TENON_SCENE_H
#define TENON_SCENE_H
#include <stdint.h>
#include <stdbool.h>
#include <stddef.h>
#include "climate.h"
#include "../assets/page_pressure.h"
#include "../assets/textransfer.h"
#include <assert.h>

enum { FILM_VARIANCE = 64, FILM_SPLIT = 128 };
enum { MAX_VOLUMES = 512, VOLUME_GROUP = 16 };
enum { MAX_LIGHTS = 32, MAX_MATERIALS = 256, MAX_TRIANGLES = 524288 };
/* These records also have a std430 layout in shaders/scene.glsl. */
typedef struct {
    float x, y, z, w;
} Vec4;
typedef struct {
    Vec4 position, normal, previous, coordinate;
} Vertex;
typedef struct {
    Vec4 origin, right, up, forward, lens;
} Camera;
typedef struct {
    Vec4 position, direction, energy, cone;
} Light;
typedef struct {
    Vec4 center, axis, energy;
} Volume;
enum {
    MAP_COUNT = 5,
    MAP_PROJECT = 64,
    MAP_TRANSFORM = 128,
    MAP_UV1 = 1 << 24,
    MAP_MASK = 1 << 25,
    MAP_SECONDARY = 1 << 26,
    MAP_BLEND = 1 << 27,
    MAP_TILED = 1 << 28,
    MAP_ALPHA = MAP_MASK | MAP_BLEND
};
// Keep texture operations separate so material evaluation does not copy
// all five transforms. xy=offset, zw=scale. Rotation is precomputed.
typedef struct {
    Vec4 uv, rotation_mask; // cos, sin, alpha cutoff, base factor alpha
} Mapping;
typedef struct {
    uint32_t offset, width, height, flags;
} Texture;
typedef struct {
    Texture image; // RGBE mip pyramid. flags points to the marginal and conditional CDFs.
    Vec4 control;  // cos(yaw), sin(yaw), radiance scale, last mip level
    Vec4 diffuse[9];
} Dome;
typedef struct {
    Vec4 origin, inverse;
    Texture layout; // atlas offset and X,Y,Z dimensions
} BakedLight;
typedef struct {
    Vec4 color, emission, surface, pattern;
    Texture maps[MAP_COUNT];
    Vec4 absorption;
} Material;
typedef struct {
    Camera current, previous;
    Vec4 zenith, horizon, ground;
    uint32_t width, height, samples, aa;
    uint32_t bounces, seed, light_count, history;
    Light lights[MAX_LIGHTS];
    Material materials[MAX_MATERIALS];
    uint32_t transmissive, volume_count, options, smoke_count;
    Vec4 bounds[MAX_VOLUMES / VOLUME_GROUP];
    Volume volumes[MAX_VOLUMES];
    Vec4 jitter;
    Mapping mapping[MAX_MATERIALS][MAP_COUNT];
    Dome dome;
    BakedLight baked;
} Scene;
typedef struct {
    Vec4 color_depth;
    Vec4 normal_roughness;
    Vec4 albedo_distance;
    Vec4 motion_id;
} Pixel;
static_assert(sizeof(Mapping) == 32 && sizeof(Vertex) == 64 && sizeof(Material) == 160 &&
                  offsetof(Scene, lights) == 240 && sizeof(Pixel) == 64,
              "std430 layout");

typedef struct {
    float lo[3];
    uint32_t skip;
    float hi[3];
    uint32_t primitive;
} TraversalNode;
static_assert(sizeof(TraversalNode) == 32, "std430 traversal node");

typedef struct {
    Camera camera;
    uint32_t width, height;
    double pixels;
    uint64_t stats[8];
    bool terrain;
} Detail;

typedef struct Gpu Gpu;
typedef struct Bvh Bvh;
typedef struct {
    Scene scene;
    Vec4 dome_value;
    Detail detail;
    Climate climate;
    int64_t atlas_id;
    uint32_t* texels;
    uint32_t texel_count, anisotropy, texel_revision, texel_bytes;
    TexDelta updates;
    TexKeep ranges[MAX_MATERIALS * MAP_COUNT + 1];
    int64_t revision;
    uint64_t shading;
    Vertex* vertices;
    TraversalNode* nodes;
    uint32_t node_capacity, node_count;
    uint32_t triangles, capacity, material_count;
    bool dirty, camera_set, completed, compute, masked, blended;
    Gpu* gpu;
    TvPressure pressure;
    uint32_t paged_faces;
    Bvh* bvh;
    struct FilmJobs* jobs;
    struct Radiance* radiance;
    struct IndexedMesh* mesh;
    struct Terrain* terrain;
    struct Terrain* fields[16];
    int64_t terrain_serial;
    struct Movie* movie;
    struct Report* reports[2];
    Pixel *pixels, *history_pixels;
    Vec4* cpu_filter;
    double film[13];
    float* variance;
    size_t pixel_count;
    uint8_t* display;
    Vec4 *resolved, *prior;
    size_t prior_count;
    uint32_t prior_width, prior_height;
    uint32_t resolved_width, resolved_height;
    size_t resolved_count, resolved_written;
    size_t written, display_count;
    double display_exposure;
    int display_pass, display_tone;
    bool display_ready, display_fxaa;
    int display_style, display_strength;
} Frame;

Frame* rt_frame(int64_t id);
Frame* cpu_tile_frame(void);
Bvh* cpu_tile_bvh(const Bvh* shared);
Gpu* gpu_create(int index, bool require_gpu, bool compute, bool dlss, int* status);
void gpu_pressure(Gpu* gpu, Frame* frame);
int64_t gpu_property(const Gpu* gpu, int field);
bool gpu_render(Gpu* gpu, Frame* frame, int denoise);
void gpu_destroy(Gpu* gpu);
void cpu_destroy(Bvh* bvh);
void radiance_destroy(struct Radiance* volume);
void mesh_destroy(struct IndexedMesh* mesh);
void terrain_destroy(struct Terrain* terrain);
static inline uint32_t image_width(const Frame* f, int pass) {
    return pass == 0 && f->resolved_width ? f->resolved_width : f->scene.width;
}
static inline uint32_t image_height(const Frame* f, int pass) {
    return pass == 0 && f->resolved_height ? f->resolved_height : f->scene.height;
}
bool screen_ready(const Frame* frame, int pass, double exposure, int tone);
bool image_write(const Frame* frame, const char* path, int channel, double exposure, int tone);
#endif
