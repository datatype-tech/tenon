#ifndef TENON_PAGE_CACHE_H
#define TENON_PAGE_CACHE_H
#include "page_format.h"
#include <stdio.h>

typedef struct {
    TvVertex* data;
    uint32_t* faces;
    uint32_t pin;
    int64_t touch;
} TvSlot;
typedef struct {
    int64_t id;
#ifdef TENON_PORTABLE
    const uint8_t* source;
#else
    FILE* file;
#endif
    TvHeader header;
    TvEntry* nodes;
    TvSlot* slots;
    uint32_t budget, resident, locked, count, epoch, matrices;
    int32_t rate, remaining;
    int64_t clock, read, bytes, evicted, deferred, limited;
    double transform[3][12];
} TvStream;

TvStream* tv_stream(int64_t handle);
bool tv_read(TvStream* book, uint32_t offset, void* data, uint32_t n);
bool tv_load(TvStream* book, uint32_t index);
#endif
