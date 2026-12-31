#ifndef TENON_TEXTURE_ATLAS_H
#define TENON_TEXTURE_ATLAS_H
#include "../render/scene.h"
#include "../texture.h"
#include "paint.h"

enum { MAX_TEXELS = 33554432, ATLAS_SLOTS = 16 };
typedef struct FileImage {
    struct FileImage* next;
    Texture image;
    uint64_t serial, mask;
    bool srgb;
    char path[];
} FileImage;
typedef struct {
    uint32_t offset, width, height, size;
    bool srgb;
} DecodedImage;
typedef struct {
    int64_t id;
    uint32_t* pixels;
    uint32_t count, capacity;
    Texture maps[MAX_MATERIALS][MAP_COUNT];
    Mapping mapping[MAX_MATERIALS][MAP_COUNT];
    /** Zero denotes the authored slot. Other entries store the source index plus one. */
    uint16_t sources[MAX_MATERIALS][MAP_COUNT];
    uint16_t defaults[MAX_MATERIALS][MAP_COUNT];
    uint8_t routed[MAX_MATERIALS];
    DecodedImage queue[MAX_MATERIALS * MAP_COUNT];
    uint32_t pending, written;
    Dome dome;
    BakedLight baked;
    FileImage* files;
    PaintGraph paint;
    struct PaintInstance* instances[MAX_MATERIALS];
    float* height_scratch;
    uint32_t height_capacity;
    struct TexPool* pool;
    uint32_t revision;
    uint64_t dome_serial;
    TexDelta inherited;
    TexKeep keeps[MAX_MATERIALS * MAP_COUNT + 1];
} Atlas;

void atlas_views(const Atlas* a, unsigned target, Texture* maps, Mapping* uv);
void atlas_changed(Atlas* a);
void atlas_filter(Atlas* a);
const Atlas* atlas_slot(unsigned i);
void forget_images(Atlas* a);
bool atlas_opacity(Atlas* a, Texture* base, const char* path);
bool atlas_reserve(Atlas* a, uint32_t count);
bool reuse_dome(Atlas* a, uint64_t serial, double yaw, double ev);
const uint32_t* atlas_pixels(const Atlas* a);
uint32_t atlas_size(const Atlas* a);
TexDelta atlas_delta(const Atlas* a);
bool bake_dome(Atlas* atlas, const float* pixels, int w, int h, double yaw, double ev);
Atlas* get_atlas(int64_t id);
bool decode_bitmap(Atlas* atlas, Texture* out, const char* path, const uint8_t* bytes, int length,
                   bool srgb);
bool decode_image(Atlas* atlas, Texture* out, const char* path, const uint8_t* bytes, int length,
                  bool srgb);
size_t mip_size(uint32_t w, uint32_t h);
#endif
