#ifndef TENON_TEXTURE_ATLAS_H
#define TENON_TEXTURE_ATLAS_H
#include "../render/scene.h"
#include "../texture.h"

enum { MAX_TEXELS = 33554432 };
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
    DecodedImage queue[MAX_MATERIALS * MAP_COUNT];
    uint32_t pending, written;
    Dome dome;
    BakedLight baked;
    struct FileImage* files;
    struct TexPool* pool;
    uint32_t revision;
} Atlas;

void atlas_changed(Atlas* a);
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
