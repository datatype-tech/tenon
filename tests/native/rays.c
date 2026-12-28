#include "photo_scene.h"
#include <stdio.h>

PortView view;
enum { COUNT = 277 };
static Point points[COUNT * 3];
static Face faces[COUNT];
static uint32_t state = 107;

static float sample(void) {
    state = photo_hash(state + 1);
    return (int)(state % 32767) / 16384.f - 1;
}
static V3 random_vector(void) {
    float x = sample();
    float y = sample();
    return vec(x, y, sample());
}

static bool compare(const PhotoMesh* mesh, int count) {
    // A single flat leaf visits every triangle. The two paths share only
    // triangle intersection math, never AABB tests or traversal ordering.
    PhotoNode all = {.count = mesh->count};
    PhotoMesh flat = *mesh;
    flat.nodes = &all;
    int hits = 0;
    for (int i = 0; i < count; i++) {
        V3 origin = random_vector();
        V3 dir = unit(random_vector());
        if (i % 4 == 1)
            dir = vec(0, -0.f, -1);
        if (i % 4 == 2)
            dir = vec(1, 0, 1e-35f);
        if (i % 4 == 3)
            dir = vec(0, 1, 0);
        PhotoRay r = {origin, dir, i % 7 ? 0 : .05f, i % 6 ? 5 : .38f, 0, i % 3 == 0};
        PhotoHit a, b;
        bool reference = photo_cast(&flat, r, &a);
        bool found = photo_cast(mesh, r, &b);
        if (reference != found || reference != photo_cast(mesh, r, NULL) ||
            (found && (a.t != b.t || a.id != b.id || a.u != b.u || a.v != b.v))) {
            fprintf(stderr, "mismatch at ray %d\n", i);
            return false;
        }
        hits += found;
    }
    return hits > count / 10 && hits < count * 9 / 10;
}

int main(void) {
    for (int i = 0; i < COUNT; ++i) {
        V3 center = random_vector();
        faces[i] = (Face){3 * i, 3 * i + 1, 3 * i + 2};
        for (int n = 0; n < 3; ++n) {
            Point* vertex = &points[3 * i + n];
            vertex->data.position = add(center, scale(random_vector(), .24f));
            vertex->tag = (i % 5 == 0) << 24;
        }
    }
    PhotoMesh mesh = {.points = points, .faces = faces, .count = COUNT};
    if (!photo_build(&mesh) || !compare(&mesh, 4096))
        return 1;
    for (int i = 0; i < COUNT; i += 3)
        points[i * 3].data.position = random_vector();
    if (!photo_refit(&mesh) || !compare(&mesh, 4096))
        return 2;
    free(mesh.nodes);
    free(mesh.ids);
    return 0;
}
