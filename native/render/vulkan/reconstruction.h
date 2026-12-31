#ifndef TENON_RECONSTRUCTION_H
#define TENON_RECONSTRUCTION_H
#include "gpu.h"

#include "../ngx/planes.h"

/** RGBA diffuse, specular, normal and roughness, then RG motion, depth and hit distance.
 * The plane offsets in primary.glsl and surface_guides use this order.
 */
enum { MOTION_DEPTH_FLOATS = 3, GUIDE_FLOATS = 16 };

typedef struct {
    VkImage image;
    VkImageView view;
    VkDeviceMemory memory;
    VkDeviceSize bytes;
    VkFormat format;
    VkExtent3D extent;
    VkImageSubresourceRange range;
    Buffer staging;
} Surface;

typedef struct Reconstruction {
    Surface images[GUIDE_COUNT];
    Surface bias;
    struct ToneMap* display;
    VkExtent3D active;
    unsigned count;
    bool ready, hdr_overridden;
} Reconstruction;

/** A surface owns a device-local image. Device-only surfaces omit staging (stride 0). */
bool reconstruction_particles(Gpu* g, Reconstruction* r);
bool surface_create(Device* d, Surface* s, VkFormat format, unsigned stride, bool output,
                    uint32_t w, uint32_t h);
void surface_free(Device* d, Surface* s);
bool surface_upload(Gpu* g, Surface* s);
bool surface_region(Gpu* g, Surface* s, VkExtent3D extent);
/** Trace and filter operate on the padded tile. Only the core region belongs to it. */
typedef struct {
    uint32_t x, y, width, height;
} Tile;

void surface_guides(Gpu* g, Tile tile, Tile core, uint32_t options);
void surface_target(Gpu* g, Surface* s);
bool surface_blit_upload(Gpu* g, Surface* s);
void surface_blit_output(Gpu* g, Surface* s);
void surface_blit_sampled(Gpu* g, Surface* s);
bool surface_download(Gpu* g, Surface* s);
bool surface_read(Gpu* g, Surface* s);
bool surface_staging(Device* d, Surface* s, unsigned stride, VkBufferUsageFlags usage);
void surface_sample_output(Gpu* g, Surface* s);
void surface_read_general(Gpu* g, Surface* s, bool begin);
void surface_copy_alpha(Gpu* g, Surface* s, const Buffer* packed);

/** Copy an image already in TRANSFER_SRC_OPTIMAL after its producer has submitted.
 * @param stride Byte width of a single source pixel.
 * @return True when the host mapping is current and safe to read.
 */
static inline bool surface_readback(Gpu* g, Surface* s, unsigned stride) {
    if (!surface_staging(&g->d, s, stride, VK_BUFFER_USAGE_TRANSFER_DST_BIT) ||
        !commands_begin(g) || !surface_read(g, s))
        return false;
    if (g->profile.pool)
        g->profile.output_bytes += (uint64_t)s->extent.width * s->extent.height * stride;
    return true;
}

bool reconstruction_size(Gpu* g, Reconstruction* bridge, unsigned w, unsigned h, unsigned ow,
                         unsigned oh);
bool reconstruction_area(Reconstruction* r, unsigned width, unsigned height);
void reconstruction_free(Gpu* g, Reconstruction* bridge);
bool reconstruction_create(Gpu* g, Reconstruction* bridge, const Frame* f);
bool reconstruction_begin(Gpu* g, Reconstruction* bridge, const Frame* f);
bool reconstruction_end(Gpu* g, Reconstruction* bridge, Frame* f);

#endif
