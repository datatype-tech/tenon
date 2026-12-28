#ifndef TENON_LAND_EDGES_H
#define TENON_LAND_EDGES_H
#include <stdbool.h>
#ifdef __cplusplus
extern "C" {
#endif

// Exact normalized coordinates for every supported power-of-two cut.
enum { LAND_UNIT = 1048576 };

typedef struct {
    double p[3], n[3], previous[3];
    int at;
} LandKnot;

typedef struct {
    LandKnot* data;
    int count, capacity;
    bool linked;
} LandStrip;

typedef struct LandCorner {
    struct LandCorner* parent;
    LandKnot point;
    int owner;
} LandCorner;

typedef struct {
    LandStrip strip[4];
    LandCorner corner[4];
    int added, links;
} LandEdges;

typedef struct {
    const LandKnot* start;
    int count, stride;
} LandRun;

void land_reset(LandEdges* edges);
bool land_push(LandStrip* strip, LandKnot v);
// A's +X or +Z edge meets B's negative edge, with increasing coordinates.
bool land_weld(LandEdges* a, int slot_a, LandEdges* b, int slot_b, int axis);
const LandKnot* land_lookup(const LandEdges* edges, int x, int z);
LandRun land_between(const LandEdges* edges, int side, int x, int z, int step);

static inline bool land_outer(int side, int x, int z, int size, int cells) {
    return side == 0 ? x == 0 : side == 1 ? z + size == cells : side == 2 ? x + size == cells : z == 0;
}

static inline int land_offset(int side, int i) {
    return side == 0 ? i * 9 : side == 1 ? 72 + i : side == 2 ? i * 9 + 8 : i;
}

#ifdef __cplusplus
}
#endif
#endif
