#include "scene_delta.h"

/** One parent per node and one containing leaf per face. These optional
 * tables are allocated only after the first sparse edit to this tree. */
static uint32_t *parent, *leaf, *dirty;
static unsigned refits;
static double baseline;

void motion_reset_tree(void) {
    free(parent);
    parent = leaf = dirty = NULL;
    refits = 0;
}

static double score(const PhotoMesh* mesh) {
    double cost = 0;
    for (int i = 0; i < mesh->nodes_used; ++i) {
        const PhotoNode* node = mesh->nodes + i;
        V3 d = sub(node->hi, node->lo);
        cost += (d.x * d.y + d.x * d.z + d.y * d.z) * (node->count ? node->count : 1);
    }
    return cost;
}

void motion_tree(const PhotoMesh* mesh) {
    motion_reset_tree();
    baseline = score(mesh);
}

static bool prepare(const PhotoMesh* mesh, int words) {
    if (parent)
        return true;
    parent = malloc((mesh->nodes_used + mesh->count + words) * sizeof(*parent));
    if (!parent)
        return false;
    leaf = parent + mesh->nodes_used;
    dirty = leaf + mesh->count;
    parent[0] = 0;
    for (int i = 0; i < mesh->nodes_used; ++i) {
        const PhotoNode* n = mesh->nodes + i;
        if (n->count) {
            for (int j = 0; j < n->count; j++)
                leaf[mesh->ids[n->first + j]] = i;
        } else {
            parent[n->first] = parent[n->first + 1] = i;
        }
    }
    return true;
}

static void mark(uint32_t node) {
    for (;;) {
        uint32_t* mask = dirty + (node >> 5);
        uint32_t bit = 1u << (node & 31);
        if (*mask & bit)
            return;
        *mask |= bit;
        if (!node)
            return;
        node = parent[node];
    }
}

static bool partial(PhotoMesh* mesh, const Writes* ranges, Writes* changed, int words) {
    memset(dirty, 0, words * sizeof(*dirty));
    for (unsigned i = 0; i < ranges->count; ++i) {
        PageSpan r = ranges->spans[i];
        for (unsigned j = 0; j < r.bytes; ++j)
            mark(leaf[r.start + j]);
    }
    /** Child indices are larger than their parent index. Process the marked
     * nodes bottom-up, then emit only bounds that really changed, in order. */
    for (int i = words - 1; i >= 0; --i) {
        for (uint32_t bits = dirty[i]; bits;) {
            int n = 31 - __builtin_clz(bits), index = 32 * i + n;
            PhotoNode old = mesh->nodes[index];
            if (!photo_refit_node(mesh, index))
                return false;
            if (!memcmp(&old, mesh->nodes + index, sizeof(old)))
                dirty[i] &= ~(1u << n);
            bits ^= 1u << n;
        }
    }
    for (int i = 0; i < words; ++i) {
        for (uint32_t bits = dirty[i]; bits; bits &= bits - 1) {
            int index = 32 * i + __builtin_ctz(bits);
            uint32_t start = index * sizeof(PhotoNode);
            motion_record(changed, start, start + sizeof(PhotoNode), 512);
        }
    }
    return true;
}

bool motion_update(PhotoMesh* mesh, const Writes* ranges, Writes* changed, bool* rebuild) {
    int words = (mesh->nodes_used + 31) / 32;
    unsigned edits = 0;
    if (ranges)
        for (unsigned i = 0; i < ranges->count; ++i)
            edits += ranges->spans[i].bytes;
    if (edits && edits * 4 < (unsigned)mesh->count && prepare(mesh, words)) {
        if (!partial(mesh, ranges, changed, words))
            return false;
    } else {
        if (!photo_refit(mesh))
            return false;
        motion_record(changed, 0, mesh->nodes_used * sizeof(PhotoNode), 0);
    }
    /** A fixed rebuild interval spikes frame time even for a waving hand.
     * Check traversal cost periodically, rebuilding only a degraded tree. */
    *rebuild = (++refits % 16 == 0 && score(mesh) > 1.35 * baseline);
    return true;
}
