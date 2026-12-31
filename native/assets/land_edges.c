#include "land_edges.h"
#include <math.h>
#include <stdlib.h>
#include <string.h>

void land_reset(LandEdges* e) {
    for (int i = 0; i < 4; i++)
        free(e->strip[i].data);
    memset(e, 0, sizeof(*e));
}

bool land_push(LandStrip* s, LandKnot v) {
    if (s->linked || (unsigned)v.at > LAND_UNIT)
        return false;
    if (s->count == s->capacity) {
        int n = s->capacity ? s->capacity * 2 : 16;
        if (n > 32768)
            return false;
        LandKnot* data = realloc(s->data, n * sizeof(*data));
        if (!data)
            return false;
        s->data = data;
        s->capacity = n;
    }
    s->data[s->count++] = v;
    return true;
}

static int compare(const void* a, const void* b) {
    return ((const LandKnot*)a)->at - ((const LandKnot*)b)->at;
}

bool land_sort(LandStrip* s) {
    if (s->linked)
        return true;
    if (!s->count)
        return false;
    qsort(s->data, s->count, sizeof(LandKnot), compare);
    int n = 1;
    for (int i = 1; i < s->count; ++i)
        if (s->data[i].at > s->data[n - 1].at)
            s->data[n++] = s->data[i];
    s->count = n;
    return s->data[0].at == 0 && s->data[n - 1].at == LAND_UNIT;
}

int land_node(int side, int eighth) {
    if (eighth > 0 && eighth < 8)
        return 4 + 7 * side + eighth - 1;
    int end = eighth == 8;
    return side == 0 ? end * 2 : side == 1 ? 2 + end : side == 2 ? 1 + end * 2 : end;
}

int land_lower(const LandStrip* s, int at) {
    int l = 0, r = s->count;
    while (l < r) {
        int m = (l + r) / 2;
        if (s->data[m].at < at)
            l = m + 1;
        else
            r = m;
    }
    return l;
}

const LandKnot* land_lookup(const LandEdges* e, int x, int z) {
    int side = x == 0 ? 0 : z == LAND_UNIT ? 1 : x == LAND_UNIT ? 2 : z == 0 ? 3 : -1;
    if (side < 0 || (unsigned)x > LAND_UNIT || (unsigned)z > LAND_UNIT)
        return NULL;
    const int at = side % 2 ? x : z;
    if (at % LAND_EIGHTH == 0) {
        const LandCorner* c = &e->corner[land_node(side, at / LAND_EIGHTH)];
        if (c->parent) {
            while (c->parent != c)
                c = c->parent;
            return &c->point;
        }
    }
    const LandStrip* s = e->strip + side;
    if (!s->linked)
        return NULL;
    int i = land_lower(s, at);
    return i < s->count && s->data[i].at == at ? s->data + i : NULL;
}

LandRun land_between(const LandEdges* e, int side, int x, int z, int step) {
    const LandStrip* s = &e->strip[side];
    if (!s->linked || !land_outer(side, x, z, step, LAND_UNIT))
        return (LandRun){0};
    int at = side % 2 ? x : z;
    int first = land_lower(s, at + 1), last = land_lower(s, at + step);
    if (first >= last)
        return (LandRun){0};
    /** Winding around the cell is +Z, +X, -Z, -X. */
    return (LandRun){s->data + (side < 2 ? first : last - 1), last - first, side < 2 ? 1 : -1};
}
