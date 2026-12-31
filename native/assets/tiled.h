#ifndef TENON_TILED_TEXTURE_H
#define TENON_TILED_TEXTURE_H
#include "mipstream.h"

/** TVT2 uses one independently checked stream per 64x64 tile. The small
 * mip tail remains contiguous and participates in the ordinary mip filter. */
enum { TVT_TILED = 0x32545654, TVT_BOOK = 0x32535454, TVT_EDGE = 64, TVT_PAGES = TVT_MAX_PAGES };

typedef struct {
    TvtEntry entry;
    uint32_t *pixels, cells, level, offset;
    bool failed, selected, wanted;
} TvtPage;

typedef struct {
    uint32_t index, score;
} TvtRequest;

typedef struct {
    double u0, v0, u1, v1;
} TvtArea;

typedef struct {
    TvtArea areas[12];
    uint32_t area_count;
} TvtWindow;

typedef struct TvtTiles {
    TvtPage* pages;
    TvtRequest* order;
    uint32_t count, requests, kept, next, finest, start, resume;
    uint32_t material, slot, base, image;
    bool feedback;
    TvtWindow window[TVT_LEVELS - 7];
} TvtTiles;

static inline uint32_t tile_edge(uint32_t n) {
    return (n + TVT_EDGE - 1) / TVT_EDGE;
}
static inline uint32_t tile_span(uint32_t n, uint32_t i) {
    uint32_t remaining = n - i * TVT_EDGE;
    return remaining < TVT_EDGE ? remaining : TVT_EDGE;
}

uint32_t tvt_check(uint32_t sum, const void* data, uint32_t size);
bool tvt_read(const TvtImage* img, uint32_t at, void* out, uint32_t len);
bool tvt_tail(TvtImage* img, uint32_t bytes, uint32_t keys);
bool tvt_tile_index(TvtImage* img);
void tvt_tile_close(TvtTiles* t);
void tvt_require(TvtWindow* t, TvtArea area);
void tvt_tile_plan(TexPool* pool, TvtImage* img);
void tvt_tile_drop(TexPool* pool, TvtImage* img);
uint32_t tvt_tile_score(TvtTiles* t);
bool tvt_tile_load(TexPool* pool, TvtImage* img);
uint32_t tvt_tile_pending(TexPool* pool, TvtImage* img);
void tvt_keep(TexPool* p, uint32_t from, uint32_t to, uint32_t count);
uint32_t tvt_tile_join(TexPool* pool, TvtImage* img, uint32_t cursor);
#endif
