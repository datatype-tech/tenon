#include "photo_scene.h"
#include <float.h>

/** Compare surface-area splits on every non-degenerate axis. Siblings
 * occupy adjacent slots, so one link suffices for an interior node. */
enum { BINS = 12, LEAF = 5, MAX_LEAF = 8, MAX_LEVELS = 40 };
typedef struct {
    V3 lo, hi;
} Bounds;
typedef struct {
    Bounds bounds;
    V3 center;
} Entry;
typedef struct {
    PhotoMesh* mesh;
    Entry* table;
    int used;
} Build;
static const Bounds empty = {{FLT_MAX, FLT_MAX, FLT_MAX}, {-FLT_MAX, -FLT_MAX, -FLT_MAX}};

static V3 lower(V3 a, V3 b) {
    return vec(a.x < b.x ? a.x : b.x, a.y < b.y ? a.y : b.y, a.z < b.z ? a.z : b.z);
}
static V3 upper(V3 a, V3 b) {
    return vec(a.x > b.x ? a.x : b.x, a.y > b.y ? a.y : b.y, a.z > b.z ? a.z : b.z);
}
static Bounds join(Bounds a, Bounds b) {
    return (Bounds){lower(a.lo, b.lo), upper(a.hi, b.hi)};
}
static float area(Bounds a) {
    V3 d = sub(a.hi, a.lo);
    return d.x * d.y + d.y * d.z + d.x * d.z;
}

typedef struct {
    int axis, mid;
    float cost, origin, step;
} Cut;

static void sweep(Entry* table, int* ids, int size, Bounds centers, int axis, Cut* cut) {
    V3 extent = sub(centers.hi, centers.lo);
    float length = component(extent, axis);
    if (!(length > 1e-8f))
        return;
    float origin = component(centers.lo, axis), step = BINS / length;
    Bounds buckets[BINS];
    int counts[BINS] = {0};
    for (int i = 0; i < BINS; i++)
        buckets[i] = empty;
    for (int i = 0; i < size; ++i) {
        Entry e = table[ids[i]];
        int k = low(BINS - 1, (int)((component(e.center, axis) - origin) * step));
        buckets[k] = join(buckets[k], e.bounds);
        counts[k]++;
    }
    float prefix[BINS];
    int count = 0;
    Bounds total = empty;
    for (int i = 0; i < BINS; ++i) {
        count += counts[i];
        total = join(total, buckets[i]);
        prefix[i] = count * area(total);
    }
    count = 0;
    total = empty;
    for (int i = BINS - 1; i > 0; --i) {
        count += counts[i];
        total = join(total, buckets[i]);
        float cost = prefix[i - 1] + count * area(total);
        if (cost < cut->cost)
            *cut = (Cut){axis, i, cost, origin, step};
    }
}

static int partition(Entry* table, int* ids, int size, Bounds box, Bounds centers) {
    Cut cut = {.mid = -1, .cost = size > MAX_LEAF ? FLT_MAX : (size - 1) * area(box)};
    for (int axis = 0; axis < 3; axis++)
        sweep(table, ids, size, centers, axis, &cut);
    if (cut.mid < 0)
        return 0;
    int left = 0;
    for (int i = 0; i < size; ++i) {
        int t = ids[i];
        if ((component(table[t].center, cut.axis) - cut.origin) * cut.step < cut.mid) {
            ids[i] = ids[left];
            ids[left++] = t;
        }
    }
    return left;
}

static void split(Build* tree, int slot, int start, int size, int level) {
    Entry* table = tree->table;
    int* ids = tree->mesh->ids + start;
    PhotoNode* node = tree->mesh->nodes + slot;
    Bounds box = empty, centers = empty;
    for (int i = 0; i < size; ++i) {
        Entry e = table[ids[i]];
        box = join(box, e.bounds);
        centers = join(centers, (Bounds){e.center, e.center});
    }
    *node = (PhotoNode){box.lo, start, box.hi, size};
    int left = 0;
    if (size > LEAF && level < MAX_LEVELS) {
        left = partition(table, ids, size, box, centers);
        /** Keep both children splittable within the fixed CPU/WGSL stack.
         * Also covers identical centroids where binning gives no split. */
        int64_t capacity = (int64_t)MAX_LEAF << (MAX_LEVELS - level - 1);
        if (left > capacity || size - left > capacity ||
            (size > MAX_LEAF && (!left || left == size)))
            left = size / 2;
    }
    if (!left || left == size) {
        tree->mesh->depth = high(level, tree->mesh->depth);
        tree->mesh->leaf = high(size, tree->mesh->leaf);
        return;
    }
    node->first = tree->used;
    node->count = 0;
    tree->used += 2;
    split(tree, node->first, start, left, level + 1);
    split(tree, node->first + 1, start + left, size - left, level + 1);
}

bool photo_build(PhotoMesh* mesh) {
    mesh->depth = mesh->leaf = mesh->nodes_used = 0;
    if (!mesh->count)
        return true;
    Entry* table = malloc(mesh->count * sizeof(Entry));
    mesh->nodes = malloc(2 * mesh->count * sizeof(PhotoNode));
    mesh->ids = malloc(mesh->count * sizeof(int));
    if (!table || !mesh->nodes || !mesh->ids) {
        free(table);
        return false;
    }
    for (int i = 0; i < mesh->count; i++) {
        Face f = mesh->faces[i];
        V3 a = mesh->points[f.a].data.position, b = mesh->points[f.b].data.position;
        V3 c = mesh->points[f.c].data.position;
        table[i].bounds = (Bounds){lower(lower(a, b), c), upper(upper(a, b), c)};
        table[i].center = scale(add(a, add(b, c)), 1.0f / 3.0f);
        V3 m = table[i].center;
        if (!isfinite(m.x) || !isfinite(m.y) || !isfinite(m.z) || fabsf(m.x) > 1e15f ||
            fabsf(m.y) > 1e15f || fabsf(m.z) > 1e15f) {
            free(table);
            return false;
        }
        mesh->ids[i] = i;
    }
    Build tree = {mesh, table, 1};
    split(&tree, 0, 0, mesh->count, 0);
    mesh->nodes_used = tree.used;
    free(table);
    return true;
}

bool photo_refit_node(PhotoMesh* mesh, int i) {
    PhotoNode* node = mesh->nodes + i;
    Bounds box = empty;
    if (node->count) {
        for (int j = 0; j < node->count; ++j) {
            Face f = mesh->faces[mesh->ids[node->first + j]];
            V3 a = mesh->points[f.a].data.position;
            V3 b = mesh->points[f.b].data.position;
            V3 c = mesh->points[f.c].data.position;
            V3 m = add(a, add(b, c));
            if (!(fabsf(m.x) <= 3e15f && fabsf(m.y) <= 3e15f && fabsf(m.z) <= 3e15f))
                return false;
            box.lo = lower(box.lo, lower(a, lower(b, c)));
            box.hi = upper(box.hi, upper(a, upper(b, c)));
        }
    } else {
        const PhotoNode* child = mesh->nodes + node->first;
        box.lo = lower(child[0].lo, child[1].lo);
        box.hi = upper(child[0].hi, child[1].hi);
    }
    node->lo = box.lo;
    node->hi = box.hi;
    return true;
}

/** The SAH builder allocates children after the parent. Walking backwards
 * updates a moving mesh without sorting or allocating new nodes. A changed
 * index buffer is valid too: the ids array is a permutation of face slots. */
bool photo_refit(PhotoMesh* mesh) {
    for (int i = mesh->nodes_used - 1; i >= 0; --i) {
        if (!photo_refit_node(mesh, i))
            return false;
    }
    return true;
}
