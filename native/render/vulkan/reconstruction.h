#ifndef TENON_RECONSTRUCTION_H
#define TENON_RECONSTRUCTION_H
#include "gpu.h"

enum { INPUT_HDR, INPUT_DEPTH, INPUT_MOTION, OUTPUT_HDR, IMAGE_COUNT };
typedef struct {
    VkImage image;
    VkImageView view;
    VkDeviceMemory memory;
    VkFormat format;
    VkExtent3D extent;
    VkImageSubresourceRange range;
    Buffer staging;
} Surface;

typedef struct {
    Surface images[IMAGE_COUNT];
} Reconstruction;

void reconstruction_free(Gpu* g, Reconstruction* bridge);
bool reconstruction_create(Gpu* g, Reconstruction* bridge, const Frame* f);
bool reconstruction_begin(Gpu* g, Reconstruction* bridge, const Frame* f);
bool reconstruction_end(Gpu* g, Reconstruction* bridge, Frame* f);

#endif
