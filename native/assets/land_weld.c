#include "land_edges.h"
#include <math.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

/** Every balanced cut contains all nine root samples. Their positions are stable
 * across levels, so even a T junction always lands on an existing vertex. */
typedef struct {
    LandEdges* field;
    LandStrip* strip;
    int side, slot, first, last, begin, end, direction;
    unsigned mask;
} Span;

static bool prepare(Span* span, LandEdges* edges, int side, int slot, int from, int to) {
    if ((unsigned)from > 8 || (unsigned)to > 8 || from == to)
        return false;
    int length = abs(to - from);
    LandStrip* strip = edges->strip + side;
    unsigned mask = ((1u << length) - 1) << (from < to ? from : to);
    if ((strip->linked & mask) || !land_sort(strip))
        return false;
    int begin = from * LAND_EIGHTH, end = to * LAND_EIGHTH;
    int first = land_lower(strip, begin), last = land_lower(strip, end);
    if (first >= strip->count || last >= strip->count || strip->data[first].at != begin ||
        strip->data[last].at != end)
        return false;
    *span = (Span){edges, strip, side, slot, first, last, from, to, from < to ? 1 : -1, mask};
    return true;
}

static LandCorner* junction(const Span* span, bool end) {
    int at = end ? span->end : span->begin;
    LandCorner* c = span->field->corner + land_node(span->side, at);
    if (!c->parent) {
        c->parent = c;
        c->point = span->strip->data[end ? span->last : span->first];
        c->owner = span->slot;
    }
    while (c->parent != c)
        c = c->parent;
    return c;
}

/** An intermediate product can be eight times the unit interval. Reject
 * off-grid input instead of rounding two distinct vertices onto one knot. */
static int map_point(const Span* from, const Span* to, int at) {
    const int64_t offset = at - from->begin * LAND_EIGHTH;
    const int64_t scaled = offset * (to->end - to->begin);
    const int denominator = from->end - from->begin;
    if (scaled % denominator)
        return -1;
    return to->begin * LAND_EIGHTH + (int)(scaled / denominator);
}

static bool agree(const LandKnot* a, const LandKnot* b, double epsilon) {
    for (int j = 0; j < 3; ++j)
        if (!(fabs(a->p[j] - b->p[j]) <= epsilon))
            return false;
    return true;
}

static int merge(const Span* a, const Span* b, LandKnot* result) {
    const LandKnot *x = a->strip->data, *y = b->strip->data;
    double scale = 1;
    for (int k = 0; k < 3; ++k)
        scale = fmax(scale, fabs(x[a->first].p[k] - x[a->last].p[k]));
    int i = a->first, j = b->first;
    int count = 0;
    while (i <= a->last) {
        if ((j - b->last) * b->direction > 0)
            return 0;
        int at = map_point(b, a, y[j].at);
        if (at < 0)
            return 0;
        if (x[i].at < at) {
            result[count++] = x[i++];
        } else if (x[i].at > at) {
            result[count] = y[j];
            result[count++].at = at;
            j += b->direction;
        } else {
            if (!agree(&x[i], &y[j], scale * 2e-6))
                return 0;
            result[count] = a->slot < b->slot ? x[i] : y[j];
            result[count++].at = at;
            ++i;
            j += b->direction;
        }
    }
    return count;
}

/** Replace only this run. Other links retain their own local UV coordinates. */
static LandKnot* replace(const Span* span, const Span* canonical, const LandKnot* points,
                         int count) {
    LandStrip* s = span->strip;
    int first = span->direction > 0 ? span->first : span->last;
    int last = span->direction > 0 ? span->last : span->first;
    int suffix = s->count - last - 1;
    LandKnot* data = malloc((first + count + suffix) * sizeof(*data));
    if (!data)
        return NULL;
    memcpy(data, s->data, first * sizeof(*data));
    for (int i = 0; i < count; ++i) {
        LandKnot v = points[span->direction > 0 ? i : count - 1 - i];
        v.at = map_point(canonical, span, v.at);
        if (v.at < 0) {
            free(data);
            return NULL;
        }
        data[first + i] = v;
    }
    memcpy(data + first + count, s->data + last + 1, suffix * sizeof(*data));
    return data;
}

static void commit(Span* span, LandKnot* data, int count) {
    LandStrip* strip = span->strip;
    int added = count - abs(span->first - span->last) - 1;
    span->field->added += added;
    ++span->field->links;
    free(strip->data);
    strip->data = data;
    strip->capacity = strip->count += added;
    strip->linked |= span->mask;
}

bool land_span(LandEdges* a, int slot_a, LandEdges* b, int slot_b, int axis, int a0, int a1, int b0,
               int b1) {
    if (!a || !b || a == b || (unsigned)axis > 1)
        return false;
    int side = axis ? 1 : 2;
    bool reverse = a0 > a1;
    Span x, y;
    if (!prepare(&x, a, side, slot_a, reverse ? a1 : a0, reverse ? a0 : a1) ||
        !prepare(&y, b, side ^ 2, slot_b, reverse ? b1 : b0, reverse ? b0 : b1))
        return false;
    int maximum = x.last - x.first + abs(y.last - y.first) + 2;
    LandKnot* points = malloc(maximum * sizeof(*points));
    if (!points)
        return false;
    int count = merge(&x, &y, points);
    LandKnot* left = count ? replace(&x, &x, points, count) : NULL;
    LandKnot* right = left ? replace(&y, &x, points, count) : NULL;
    free(points);
    if (!right) {
        free(left);
        return false;
    }
    for (int end = 0; end < 2; ++end) {
        LandCorner* u = junction(&x, end);
        LandCorner* v = junction(&y, end);
        if (u->owner < v->owner)
            v->parent = u;
        else
            u->parent = v;
    }
    commit(&x, left, count);
    commit(&y, right, count);
    return true;
}
