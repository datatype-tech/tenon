#ifndef TENON_MIPSTREAM_H
#define TENON_MIPSTREAM_H
#include "atlas.h"
#include <stdlib.h>
#include <string.h>

enum { TVT_FULL = 0x31545654, TVT_SPLIT = 0x31535454, TVT_LEVELS = 14, TVT_BLOCK = 65536 };
typedef struct {
    uint32_t magic, width, height, srgb, levels, root, length, check;
} TvtHeader;
typedef struct {
    uint32_t offset, length, check;
} TvtEntry;
typedef struct {
    uint32_t width, height, key, *pixels;
} TvtMip;

typedef struct TvtImage {
    TvtHeader h;
    struct TvtTiles* tiles;
    TvtEntry entries[TVT_LEVELS];
    TvtMip mips[TVT_LEVELS];
    char* path;
    const uint8_t *embedded, *keys;
    uint32_t size, level, goal, demand, offset;
    uint32_t blocked, cursor, published;
    uint8_t* encoded;
    uint64_t waiting;
} TvtImage;

typedef struct {
    uint16_t pixels;
    uint8_t owner[MAP_COUNT];
} TvtDemand;

typedef struct TexPool {
    TvtImage* images[MAX_MATERIALS * MAP_COUNT];
    TvtImage* links[MAX_MATERIALS][MAP_COUNT];
    uint32_t n, roots, budget, rate, spent, pending, resident, failures, limited;
    uint64_t read, promotions, drops;
    uint32_t pages, loaded, wanted, denied;
    uint32_t headers, sampled, prioritized;
    PageFeedback* feedback;
    /** Pending I/O retains no host pointer. Each in-flight level is already
     * included in the decoded target. Track encoded staging separately. */
    uint64_t turn;
    /** Retain the last completed request set through edits before the next advance. */
    TvtDemand requested[2][MAX_MATERIALS];
    uint32_t cursor;
    /** A contiguous view keeps each existing ray backend's sampling ABI. */
    uint32_t *joined, count, original;
    TexDelta updates;
    TexKeep ranges[MAX_MATERIALS * MAP_COUNT + 1];
    bool dirty;
} TexPool;

/** Resolve a single authored link, even if that material also overrides the slot. */
static inline unsigned tvt_owner(const Atlas* a, unsigned material, unsigned slot) {
    unsigned link = a->sources[material][slot];
    return link ? link - 1 : material;
}

/** The scheduler reads the same owner as atlas_views without copying any page state. */
static inline TvtImage* tvt_bound(const Atlas* a, unsigned material, unsigned slot) {
    return a->pool->links[tvt_owner(a, material, slot)][slot];
}

/** Record the strongest request for one receiver. Build sorted lists only during a trace. */
static inline void tvt_observe(Atlas* a, unsigned material, unsigned pixels) {
    TexPool* p = a->pool;
    if (!p->pages)
        return;
    TvtDemand* next = &p->requested[(p->turn + 1) & 1u][material];
    if (pixels <= next->pixels)
        return;
    next->pixels = (uint16_t)pixels;
    for (unsigned k = 0; k < MAP_COUNT; ++k)
        next->owner[k] = (uint8_t)tvt_owner(a, material, k);
}

static inline uint32_t tvt_pixels(const TvtImage* image, uint32_t level) {
    return image->mips[level].width * image->mips[level].height;
}

bool tvt_inflate(const uint8_t* src, uint32_t length, uint32_t* pixels, uint32_t count);
TvtImage* tvt_open(const char* path, bool srgb);
void tvt_close(TvtImage* image);
int tvt_block(TvtImage* image, uint32_t level, uint32_t start, void* out, uint32_t len);
bool tvt_decode(TvtImage* image, uint32_t level, const uint8_t* bytes);
void tvt_release(TexPool* pool);
bool tvt_join(Atlas* a);
#endif
