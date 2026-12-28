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

static bool sorted(LandStrip* s) {
    if (s->linked || !s->count)
        return false;
    qsort(s->data, s->count, sizeof(LandKnot), compare);
    int n = 1;
    for (int i = 1; i < s->count; ++i)
        if (s->data[i].at > s->data[n - 1].at)
            s->data[n++] = s->data[i];
    s->count = n;
    return s->data[0].at == 0 && s->data[n - 1].at == LAND_UNIT;
}

static LandCorner* junction(LandEdges* e, int side, int end, int slot, LandKnot v) {
    int index = side == 0 ? end * 2 : side == 1 ? 2 + end : side == 2 ? 1 + end * 2 : end;
    LandCorner* c = e->corner + index;
    if (!c->parent) {
        c->parent = c;
        c->point = v;
        c->owner = slot;
    }
    while (c->parent != c)
        c = c->parent;
    return c;
}

// Require a continuous height source. Tiny differences can arise from
// composing adjacent world transforms, especially on float-only players.
static bool agree(const LandKnot* a, const LandKnot* b, double epsilon) {
    for (int j = 0; j < 3; ++j)
        if (!(fabs(a->p[j] - b->p[j]) <= epsilon))
            return false;
    return true;
}

bool land_weld(LandEdges* a, int slot_a, LandEdges* b, int slot_b, int axis) {
    const int side = axis ? 1 : 2, opposite = side ^ 2;
    LandStrip *x = a->strip + side, *y = b->strip + opposite;
    if (!sorted(x) || !sorted(y))
        return false;
    double scale = 1;
    for (int v = 0; v < 3; ++v)
        scale = fmax(scale, fabs(x->data[0].p[v] - x->data[x->count - 1].p[v]));
    LandKnot* points = malloc((x->count + y->count) * sizeof(*points));
    if (!points)
        return false;
    int n = 0, i = 0, j = 0;
    while (i < x->count || j < y->count) {
        if (j == y->count || (i < x->count && x->data[i].at < y->data[j].at)) {
            points[n++] = x->data[i++];
        } else if (i == x->count || y->data[j].at < x->data[i].at) {
            points[n++] = y->data[j++];
        } else {
            if (!agree(x->data + i, y->data + j, scale * 2e-6)) {
                free(points);
                return false;
            }
            points[n++] = slot_a < slot_b ? x->data[i] : y->data[j];
            ++i;
            ++j;
        }
    }
    LandKnot* copy = malloc(n * sizeof(*copy));
    if (!copy) {
        free(points);
        return false;
    }
    // All edges meeting at a corner must share one position, normal and
    // previous position, even in a 2-by-2 block with four different LODs.
    for (int end = 0; end < 2; ++end) {
        LandCorner* u = junction(a, side, end, slot_a, x->data[end * (x->count - 1)]);
        LandCorner* v = junction(b, opposite, end, slot_b, y->data[end * (y->count - 1)]);
        if (u->owner < v->owner) v->parent = u;
        else u->parent = v;
    }
    a->added += n - x->count;
    b->added += n - y->count;
    ++a->links;
    ++b->links;
    free(x->data);
    free(y->data);
    memcpy(copy, points, n * sizeof(*copy));
    *x = (LandStrip){points, n, n, true};
    *y = (LandStrip){copy, n, n, true};
    return true;
}

static int lower(const LandStrip* s, int at) {
    int l = 0, r = s->count;
    while (l < r) {
        int m = (l + r) / 2;
        if (s->data[m].at < at) l = m + 1;
        else r = m;
    }
    return l;
}

const LandKnot* land_lookup(const LandEdges* e, int x, int z) {
    if ((x == 0 || x == LAND_UNIT) && (z == 0 || z == LAND_UNIT)) {
        const LandCorner* c = &e->corner[(x > 0) + 2 * (z > 0)];
        if (!c->parent)
            return NULL;
        while (c->parent != c)
            c = c->parent;
        return &c->point;
    }
    int side = x == 0 ? 0 : z == LAND_UNIT ? 1 : x == LAND_UNIT ? 2 : z == 0 ? 3 : -1;
    if (side < 0 || !e->strip[side].linked)
        return NULL;
    const LandStrip* s = e->strip + side;
    const int at = side % 2 ? x : z;
    int i = lower(s, at);
    return i < s->count && s->data[i].at == at ? s->data + i : NULL;
}

LandRun land_between(const LandEdges* e, int side, int x, int z, int step) {
    const LandStrip* s = &e->strip[side];
    if (!s->linked || !land_outer(side, x, z, step, LAND_UNIT))
        return (LandRun){0};
    int at = side % 2 ? x : z;
    int first = lower(s, at + 1), last = lower(s, at + step);
    if (first >= last)
        return (LandRun){0};
    // Winding around the cell is +Z, +X, -Z, -X.
    return (LandRun){s->data + (side < 2 ? first : last - 1), last - first, side < 2 ? 1 : -1};
}
