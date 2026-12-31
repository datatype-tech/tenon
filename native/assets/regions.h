#ifndef TENON_REGION_IO_H
#define TENON_REGION_IO_H
#include "../regions.h"
#include <stdbool.h>
#include <stddef.h>

enum { REGION_BLOCK = 65536, REGION_FILES = 8192, REGION_COUNT = 1024, REGION_SOURCES = 16 };
typedef struct {
    char* path;
    uint8_t* data;
    uint32_t size, loaded;
    const uint8_t* table;
    uint64_t pin, touch, serial, visited;
} RegionFile;

typedef struct {
    int* files;
    uint32_t size, count;
} Region;

typedef struct {
    int region, rank;
} Interest;

typedef struct {
    Interest queue[REGION_SOURCES * 2];
    int size, count, focus, priority, skip, lead;
} StreamPlan;

typedef struct {
    int64_t id;
    struct RegionIndex* index;
    StreamPlan plan;
    int stream[4];
    uint64_t epoch, clock, read, evicted, deferred;
    uint32_t budget, used, rate, count, pending, spent;
    int64_t stage[8], reused, reused_bytes;
    struct Model *oldest, *newest;
    uint64_t model_limit, model_bytes;
    int64_t hits, misses, saved, removed, reused_vertices;
    RegionFile* assets;
    Region groups[REGION_COUNT];
} Library;

Library* region_library(int64_t id);
Library* region_current(void);
void region_drop_models(Library* owner, uint64_t serial);
int region_load(Library* owner, Region* group);
int region_add(Library* p, int32_t group, const char* file);
char* region_path(const char* path);
bool region_info(RegionFile* file);
int region_block(RegionFile* file, uint32_t length);
const RegionFile* region_lookup(const Library* selected, const char* path);
uint64_t region_serial(const char* file);
void region_reused(uint32_t bytes);
const uint8_t* region_data(const char* path, int* length);
#endif
