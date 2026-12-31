#include "photo_scene.h"
#include <stdio.h>

#define CHECK(expr)                                                                                \
    do {                                                                                           \
        if (!(expr)) {                                                                             \
            fprintf(stderr, "%d: %s\n", __LINE__, #expr);                                          \
            return false;                                                                          \
        }                                                                                          \
    } while (0)

enum { FACES = 32779 };
static Face faces[FACES];
static Point points[FACES * 3];
static unsigned char seen[FACES];
static int nodes, depth, largest;

static bool contains(const PhotoNode* n, V3 p) {
    return p.x >= n->lo.x && p.x <= n->hi.x && p.y >= n->lo.y && p.y <= n->hi.y && p.z >= n->lo.z &&
           p.z <= n->hi.z;
}

static bool audit(const PhotoMesh* mesh, int slot, int level) {
    CHECK(level <= 40 && slot >= 0 && slot < mesh->nodes_used);
    ++nodes;
    const PhotoNode* n = mesh->nodes + slot;
    if (!n->count) {
        CHECK(n->first > slot && n->first + 1 < mesh->nodes_used);
        for (int k = n->first; k <= n->first + 1; ++k) {
            CHECK(contains(n, mesh->nodes[k].lo) && contains(n, mesh->nodes[k].hi));
            CHECK(audit(mesh, k, level + 1));
        }
        return true;
    }
    CHECK(n->count > 0 && n->count <= 8 && n->first >= 0 && n->first + n->count <= mesh->count);
    largest = high(largest, n->count);
    depth = high(depth, level);
    for (int j = 0; j < n->count; ++j) {
        int id = mesh->ids[n->first + j];
        CHECK(id >= 0 && id < mesh->count && !seen[id]);
        seen[id] = 1;
        for (int i = 0; i < 3; ++i)
            CHECK(contains(n, points[3 * id + i].data.position));
    }
    return true;
}

static bool verify(const PhotoMesh* mesh) {
    memset(seen, 0, sizeof seen);
    nodes = depth = largest = 0;
    CHECK(audit(mesh, 0, 0));
    CHECK(nodes == mesh->nodes_used && largest == mesh->leaf && depth == mesh->depth);
    for (int i = 0; i < mesh->count; ++i)
        CHECK(seen[i]);
    return true;
}

static bool exercise(int mode, int count) {
    for (int i = 0; i < count; ++i) {
        /** Equal bounds with varying centroids prevent any immediate SAH gain.
         * Repeated centroids eliminate all bin boundaries. The last two cases
         * cover nearly coincident centroids and very skewed distributions. */
        float x = mode == 0   ? (float)i / count
                  : mode == 1 ? 0
                  : mode == 2 ? i * 1e-14f
                              : ldexpf(1, -(i % 70));
        int j = i * 3;
        faces[i] = (Face){j, j + 1, j + 2};
        points[j].data.position = vec(-1, -1, 0);
        points[j + 1].data.position = vec(1, 1, 0);
        points[j + 2].data.position = vec(x, 1, 0);
    }
    PhotoMesh mesh = {.points = points, .faces = faces, .count = count};
    CHECK(photo_build(&mesh));
    CHECK(verify(&mesh));
    points[(count - 1) * 3].data.position.z = 15;
    CHECK(photo_refit(&mesh));
    CHECK(verify(&mesh));
    free(mesh.nodes);
    free(mesh.ids);
    return true;
}

int main(void) {
    for (int n = 1; n <= 18; ++n)
        if (!exercise(0, n))
            return 1;
    for (int mode = 0; mode < 4; ++mode)
        if (!exercise(mode, FACES))
            return 1;
    return 0;
}
