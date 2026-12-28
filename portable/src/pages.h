#ifndef TENON_PLAYER_PAGES_H
#define TENON_PLAYER_PAGES_H
#include "geometry.h"
#include "terrain.h"

enum { PAGE_SIDE = 9, SAMPLES = 81, PAGE_LIMIT = 2048, SLOTS = 8192 };
typedef struct {
    int x, z, size;
} Tile;
typedef struct {
    Tile tile;
    int filled, vertex;
    uint64_t last;
    Corner grid[SAMPLES];
} Page;
typedef struct {
    int cells, limit, resident, requested, hits, evictions, misses, seams, triangles;
    int cursor, matrices;
    bool selecting, pending;
    int64_t token;
    uint64_t tick;
    double extent, low, high;
    Page* pages;
    int lookup[SLOTS];
    Tile tiles[PAGE_LIMIT];
    Page *active[PAGE_LIMIT], *missing[PAGE_LIMIT], *unused[PAGE_LIMIT];
} TerrainPages;

extern TerrainPages* port_field;
#define land (*port_field)
void port_reset_field(void);
Page* port_tile(int x, int z, int size);
bool port_load_pages(void);
#endif
