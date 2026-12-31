#include "body.h"

/** Keep a small stackless tree of fixed colliders for visibility rays and
 * character casts. Slots refer to indices, so growing the body array is safe.
 * Moving bodies form a separate live list, never stale copies of transforms. */
typedef struct {
    double lo[3], hi[3];
    int first, count, after;
} Branch;
typedef struct ProbeTree {
    int fixed, total, size;
    int* order;
    Branch nodes[];
} ProbeTree;

void port_invalidate_probes(Space* w) {
    free(w->tree);
    w->tree = NULL;
}

/** The body store compacts by swapping in the last slot. Appended moving
 * bodies have no entry in the tree. Replacing an existing moving slot with
 * another keeps that index valid, only the former tail needs to disappear. */
void port_probe_remove(Space* w, Body* at) {
    ProbeTree* t = w->tree;
    if (!t)
        return;
    int last = w->count - 1;
    if (!at->motion || !w->list[last].motion) {
        port_invalidate_probes(w);
        return;
    }
    if (last >= t->total)
        return;
    for (int i = t->fixed; i < t->total; ++i)
        if (t->order[i] == last) {
            t->order[i] = t->order[--t->total];
            return;
        }
    port_invalidate_probes(w);
}

static void divide(Space* w, int first, int end, int depth) {
    ProbeTree* tree = w->tree;
    Branch* node = tree->nodes + tree->size++;
    node->first = first;
    node->count = end - first;
    double low[3], high[3];
    for (int k = 0; k < 3; k++) {
        low[k] = node->lo[k] = INFINITY;
        high[k] = node->hi[k] = -INFINITY;
    }
    for (int i = first; i < end; ++i) {
        const Body* b = w->list + tree->order[i];
        for (int k = 0; k < 3; k++) {
            double p = b->p[k], r = b->extent[k];
            if (p < low[k])
                low[k] = p;
            if (p > high[k])
                high[k] = p;
            if (p - r < node->lo[k])
                node->lo[k] = p - r;
            if (p + r > node->hi[k])
                node->hi[k] = p + r;
        }
    }
    if (end - first > 5 && depth < 28) {
        int axis = 0;
        for (int k = 1; k < 3; k++)
            if (high[k] - low[k] > high[axis] - low[axis])
                axis = k;
        double mid = (low[axis] + high[axis]) * .5;
        int split = first;
        for (int i = first; i < end; ++i) {
            int id = tree->order[i];
            if (w->list[id].p[axis] < mid) {
                tree->order[i] = tree->order[split];
                tree->order[split++] = id;
            }
        }
        /** Avoid chains for coincident centroids and highly skewed scales. */
        int floor = (end - first + 7) / 8;
        if (split - first < floor || end - split < floor)
            split = (first + end) / 2;
        node->count = 0;
        divide(w, first, split, depth + 1);
        divide(w, split, end, depth + 1);
    }
    node->after = tree->size;
}

static ProbeTree* prepare(Space* w) {
    if (w->tree)
        return w->tree;
    int fixed = 0;
    for (int i = 0; i < w->count; ++i)
        fixed += !w->list[i].motion;
    size_t nodes = fixed ? 2 * fixed - 1 : 0;
    ProbeTree* tree = malloc(sizeof(*tree) + nodes * sizeof(Branch) + w->count * sizeof(int));
    if (!tree)
        return NULL;
    *tree = (ProbeTree){.fixed = fixed, .total = w->count, .order = (int*)(tree->nodes + nodes)};
    int a = 0, b = fixed;
    for (int i = 0; i < w->count; ++i)
        tree->order[w->list[i].motion ? b++ : a++] = i;
    w->tree = tree;
    if (fixed)
        divide(w, 0, fixed, 0);
    return tree;
}

static bool crosses(const Branch* n, const double* start, const double* inverse, const double* pad,
                    double far) {
    double near = 0;
    for (int k = 0; k < 3; ++k) {
        double a = n->lo[k] - start[k] - pad[k], b = n->hi[k] - start[k] + pad[k];
        if (!inverse[k]) {
            if (a > 0 || b < 0)
                return false;
        } else {
            double enter = (inverse[k] > 0 ? a : b) * inverse[k];
            double exit = (inverse[k] > 0 ? b : a) * inverse[k];
            if (enter > near)
                near = enter;
            if (exit < far)
                far = exit;
            if (near > far)
                return false;
        }
    }
    return true;
}

void port_physics_query(Space* w, const double* start, const double* delta, const double* half,
                        int layer, const double* best, ProbeVisit visit, void* ctx) {
    ProbeTree* t = prepare(w);
    if (!t) {
        for (int i = 0; i < w->count; ++i) {
            Body* b = w->list + i;
            if (layer == -1 || layer == (b->motion != 0))
                visit(b, ctx);
        }
        return;
    }
    if (layer != 1 && t->size) {
        double inv[3], pad[3];
        for (int k = 0; k < 3; ++k) {
            inv[k] = fabs(delta[k]) < 1e-14 ? 0 : 1 / delta[k];
            pad[k] = (half ? half[k] : 0) + 2e-7;
        }
        for (int id = 0; id < t->size;) {
            const Branch* n = t->nodes + id;
            if (!crosses(n, start, inv, pad, *best > 1 ? 1 : *best)) {
                id = n->after;
                continue;
            }
            for (int i = n->first; i < n->first + n->count; ++i)
                visit(w->list + t->order[i], ctx);
            ++id;
        }
    }
    if (layer != 0) {
        for (int i = t->fixed; i < t->total; ++i)
            visit(w->list + t->order[i], ctx);
        for (int i = t->total; i < w->count; ++i)
            visit(w->list + i, ctx);
    }
}
