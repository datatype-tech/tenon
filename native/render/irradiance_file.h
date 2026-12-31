#ifndef TENON_IRRADIANCE_FILE_H
#define TENON_IRRADIANCE_FILE_H
#include <math.h>
#include <stdbool.h>
#include <stdint.h>

enum { LIGHT_GRID_LIMIT = 262144, LIGHT_GRID_VERSION = 1 };
/** Targets are little endian. The volume is sampled at the two end points
 * of each axis. X varies fastest, then Y and Z. */
typedef struct {
    uint8_t magic[4];
    uint32_t version, width, height, depth, samples;
    float low[3], high[3];
} IrradianceHeader;
typedef struct {
    uint32_t rgb[6];   /** linear RGBE lobes in +X, -X, +Y, -Y, +Z, -Z order */
    uint32_t reach[2]; /** axis hit distance in cells, positive and negative */
} IrradianceCell;

static inline bool valid_irradiance(const IrradianceHeader* h) {
    if (h->magic[0] != 'T' || h->magic[1] != 'G' || h->magic[2] != 'I' || h->magic[3] ||
        h->version != LIGHT_GRID_VERSION || h->samples < 16 || h->samples > 1024)
        return false;
    const unsigned n[3] = {h->width, h->height, h->depth};
    for (int k = 0; k < 3; k++)
        if (n[k] < 2 || n[k] > 96 ||
            !(fabsf(h->low[k]) <= 1e6f && fabsf(h->high[k]) <= 1e6f &&
              h->high[k] - h->low[k] >= 0.001f * (n[k] - 1)))
            return false;
    return n[0] * n[1] * n[2] <= LIGHT_GRID_LIMIT;
}
#endif
