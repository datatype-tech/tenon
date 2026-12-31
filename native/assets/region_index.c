#include "regions.h"
#include <math.h>
#include <stdlib.h>

/** A median split bounds depth by seven at the world limit of 1024 regions. */
enum { LEAF = 8 };
typedef struct {
    double x, z, r2;
    int region;
} Circle;

typedef struct {
    double x0, x1, z0, z1, r2;
} Bounds;

typedef struct RegionIndex {
    int size, capacity;
    Bounds* nodes;
    Circle circles[];
} RegionIndex;

typedef struct {
    double x, z, score;
    int prior, best;
} Query;

static int order_x(const void* a, const void* b) {
    const Circle *left = a, *right = b;
    if (left->x == right->x)
        return left->region - right->region;
    return left->x < right->x ? -1 : 1;
}

static int order_z(const void* a, const void* b) {
    const Circle *left = a, *right = b;
    if (left->z == right->z)
        return left->region - right->region;
    return left->z < right->z ? -1 : 1;
}

static void build(Bounds* nodes, int node, Circle* cells, int count) {
    Bounds b = {cells->x, cells->x, cells->z, cells->z, cells->r2};
    for (int i = 1; i < count; ++i) {
        const Circle* c = cells + i;
        if (c->x < b.x0)
            b.x0 = c->x;
        if (c->x > b.x1)
            b.x1 = c->x;
        if (c->z < b.z0)
            b.z0 = c->z;
        if (c->z > b.z1)
            b.z1 = c->z;
        if (c->r2 > b.r2)
            b.r2 = c->r2;
    }
    nodes[node] = b;
    if (count <= LEAF)
        return;
    qsort(cells, count, sizeof(Circle), b.x1 - b.x0 >= b.z1 - b.z0 ? order_x : order_z);
    int mid = count / 2;
    build(nodes, node * 2 + 1, cells, mid);
    build(nodes, node * 2 + 2, cells + mid, count - mid);
}

/** Append in declaration order and index the last cell before the first simulation tick. */
int32_t tenon_regions_bounds(int64_t id, int32_t index, int32_t count, double x, double z,
                             double radius) {
    Library* p = region_library(id);
    if (!p || p->epoch || count < 1 || count > REGION_COUNT || index < 0 || index >= count ||
        !isfinite(x) || !isfinite(z) || !(radius > 0 && radius <= 1e9))
        return 0;
    if (!p->index) {
        if (index)
            return 0;
        int leaves = 1;
        while (leaves * LEAF < count)
            leaves *= 2;
        size_t size = sizeof(RegionIndex) + sizeof(Circle) * count;
        p->index = malloc(size + sizeof(Bounds) * (2 * leaves - 1));
        if (!p->index)
            return 0;
        p->index->size = 0;
        p->index->capacity = count;
        p->index->nodes = (Bounds*)((unsigned char*)p->index + size);
    }
    RegionIndex* tree = p->index;
    if (tree->capacity != count || tree->size != index)
        return 0;
    tree->circles[tree->size++] = (Circle){x, z, radius * radius, index};
    if (tree->size == count)
        build(tree->nodes, 0, tree->circles, count);
    return 1;
}

/** Distance to the box of centers is a lower bound for every center inside.
 * Reject only strict inequalities, preserving boundary hits and the hysteresis rule. */
static void search(const Bounds* nodes, int node, const Circle* cells, int count, Query* q) {
    const Bounds* box = nodes + node;
    double x = q->x, z = q->z;
    double dx = x < box->x0 ? x - box->x0 : x > box->x1 ? x - box->x1 : 0;
    double dz = z < box->z0 ? z - box->z0 : z > box->z1 ? z - box->z1 : 0;
    double lower = dx * dx + dz * dz;
    if (lower > box->r2 || lower * 0.9 > q->score)
        return;
    if (count > LEAF) {
        int mid = count / 2;
        search(nodes, node * 2 + 1, cells, mid, q);
        search(nodes, node * 2 + 2, cells + mid, count - mid, q);
        return;
    }
    for (int i = 0; i < count; ++i) {
        const Circle* c = cells + i;
        dx = x - c->x;
        dz = z - c->z;
        double distance = dx * dx + dz * dz;
        if (distance > c->r2)
            continue;
        double score = c->region == q->prior ? distance * 0.9 : distance;
        if (score < q->score || (score == q->score && c->region < q->best)) {
            q->score = score;
            q->best = c->region;
        }
    }
}

int32_t tenon_regions_locate(int64_t id, double x, double z, int32_t prior) {
    Library* p = region_library(id);
    const RegionIndex* tree = p ? p->index : NULL;
    if (!tree || tree->size != tree->capacity || !isfinite(x) || !isfinite(z))
        return -1;
    Query query = {x, z, 1e300, prior, -1};
    search(tree->nodes, 0, tree->circles, tree->size, &query);
    return query.best;
}
