#ifndef TENON_LAND_EDGES_H
#define TENON_LAND_EDGES_H
#include <stdbool.h>
#ifdef __cplusplus
extern "C" {
#endif

/** A finest-level step contains lcm(1..8) units. Any ratio of two root-edge
 * segments therefore maps every original vertex to an exact integer coordinate. */
enum { LAND_UNIT = 840 * 1048576, LAND_EIGHTH = LAND_UNIT / 8 };

typedef struct {
    double p[3], n[3], previous[3];
    int at;
} LandKnot;

typedef struct {
    LandKnot* data;
    int count, capacity;
    unsigned linked;
} LandStrip;

typedef struct LandCorner {
    struct LandCorner* parent;
    LandKnot point;
    int owner;
} LandCorner;

typedef struct {
    LandStrip strip[4];
    /** Four corners plus seven interior junctions per side, shared by every page cut. */
    LandCorner corner[32];
    int added, links;
} LandEdges;

typedef struct {
    const LandKnot* start;
    int count, stride;
} LandRun;

void land_reset(LandEdges* edges);
bool land_push(LandStrip* strip, LandKnot v);
bool land_sort(LandStrip* strip);
int land_lower(const LandStrip* strip, int at);
int land_node(int side, int eighth);
/** Join disjoint runs on A's +X or +Z edge and B's opposite edge.
 * @param a0 First endpoint on A in eighths. B may run in the opposite direction.
 */
bool land_span(LandEdges* a, int slot_a, LandEdges* b, int slot_b, int axis, int a0, int a1, int b0,
               int b1);
const LandKnot* land_lookup(const LandEdges* edges, int x, int z);
LandRun land_between(const LandEdges* edges, int side, int x, int z, int step);

static inline bool land_outer(int side, int x, int z, int size, int cells) {
    return side == 0   ? x == 0
           : side == 1 ? z + size == cells
           : side == 2 ? x + size == cells
                       : z == 0;
}

static inline int land_offset(int side, int i) {
    return side == 0 ? i * 9 : side == 1 ? 72 + i : side == 2 ? i * 9 + 8 : i;
}

#ifdef __cplusplus
}
#endif
#endif
