#ifndef TENON_PAGE_CACHE_H
#define TENON_PAGE_CACHE_H
#include "page_format.h"
#include <stdio.h>

typedef struct {
    uint32_t older, newer;
} TvLinks;

typedef struct {
    TvVertex* data;
    uint32_t* faces;
    uint32_t pin;
    /** Directory validation finishes before the resident list is initialized. */
    union {
        int64_t source_faces;
        TvLinks lru;
    };
} TvSlot;
typedef struct {
    int64_t id;
#ifdef TENON_PORTABLE
    const uint8_t* source;
    uint32_t embedded;
    const uint8_t *coarse, *keys;
#else
    FILE* file;
#endif
    TvHeader header;
    TvEntry* nodes;
    TvSlot* slots;
    uint32_t budget, resident, locked, count, epoch, matrices, gpu_slots;
    int32_t rate, remaining;
    int64_t read, bytes, evicted, deferred, limited;
    double transform[3][12];
} TvStream;

TvStream* tv_stream(int64_t handle);
bool tv_read(TvStream* book, uint32_t offset, void* data, uint32_t n);
enum { TV_INVALID = -1, TV_PENDING = 0, TV_READY = 1 };
int tv_load(TvStream* book, uint32_t index);
#ifdef TENON_PORTABLE
enum { TPS1 = 0x31535054 };
bool tv_blocks(TvStream* book);
#ifdef __wasm__
void tv_prefetch(const TvStream* book, uint32_t index);
#endif
int tv_payload(const TvStream* book, uint32_t index, const uint8_t** data);
#endif
#endif
