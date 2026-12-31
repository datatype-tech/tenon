#ifndef TENON_PAGE_FORMAT_H
#define TENON_PAGE_FORMAT_H
#include "../pages.h"
#include <math.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdlib.h>
#include <string.h>

/** TVG1 is little endian on all supported targets. Directory entries are
 * postorder, so both child indices always precede their parent. */
enum { TVG1 = 0x31475654, TVG_NONE = 0xffffffffu, TVG_MAX = 524288, TVG_NODES = 65535 };
typedef struct {
    uint32_t magic, count, source, length, check;
} TvHeader;
typedef struct {
    float center[3], radius, error;
    uint32_t left, right, offset, length, vertices, faces, mask, check;
} TvEntry;
typedef struct {
    float p[3], n[3], uv[4];
} TvVertex;

_Static_assert(sizeof(TvHeader) == 20 && sizeof(TvEntry) == 52 && sizeof(TvVertex) == 40,
               "TVG layout");

/** Detect truncated or mixed-version pages without reading the rest of the file. */
static inline uint32_t tv_check(const void* data, size_t bytes) {
    const uint8_t* p = data;
    uint32_t result = 2166136261u;
    for (size_t i = 0; i < bytes; i++)
        result = (result ^ p[i]) * 16777619u;
    return result;
}
static inline unsigned tv_stride(unsigned mask) {
    return 12 + ((mask & 1) ? 12 : 0) + ((mask & 2) ? 8 : 0) + ((mask & 4) ? 8 : 0);
}
static inline unsigned tv_width(unsigned count) {
    return count <= 256 ? 1 : count <= 65536 ? 2 : 4;
}
static inline uint32_t tv_length(const TvEntry* entry) {
    return tv_stride(entry->mask) * entry->vertices + tv_width(entry->vertices) * entry->faces * 3;
}
static inline uint32_t tv_cost(const TvEntry* entry) {
    return (uint32_t)(sizeof(TvVertex) * entry->vertices + 12 * entry->faces);
}
static inline bool tv_bounds(const TvEntry* node) {
    return isfinite(node->center[0]) && isfinite(node->center[1]) && isfinite(node->center[2]) &&
           isfinite(node->radius) && isfinite(node->error) && node->radius >= 0 && node->error >= 0;
}
#endif
