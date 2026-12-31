#include "photo_scene.h"
#include <stdio.h>
#include <string.h>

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

/** Include negative zero, a near-parallel component and finite far planes. */
static PhotoRay query(int i) {
    V3 origin = random_vector();
    V3 dir = unit(random_vector());
    if (i % 4 == 1)
        dir = vec(0, -0.f, -1);
    if (i % 4 == 2)
        dir = vec(1, 0, 1e-35f);
    if (i % 4 == 3)
        dir = vec(0, 1, 0);
    return (PhotoRay){origin, dir, i % 7 ? 0 : .05f, i % 6 ? 5 : .38f, 0, i % 3 == 0};
}

static bool generate(PhotoMesh* mesh) {
    state = 107;
    for (int i = 0; i < COUNT; ++i) {
        V3 center = random_vector();
        faces[i] = (Face){3 * i, 3 * i + 1, 3 * i + 2};
        for (int n = 0; n < 3; ++n) {
            Point* vertex = &points[3 * i + n];
            vertex->data.position = add(center, scale(random_vector(), .24f));
            vertex->tag = (i % 5 == 0) << 24;
        }
    }
    *mesh = (PhotoMesh){.points = points, .faces = faces, .count = COUNT};
    return photo_build(mesh);
}

#ifdef TENON_RAY_MEASURE
enum { RAYS = 8192 };
static PhotoMesh tree;
static PhotoRay data[RAYS];

/** Prepare the same mesh and queries outside the measured loop. */
__attribute__((export_name("prepare"))) int prepare(void) {
    if (!generate(&tree))
        return 0;
    for (int i = 0; i < RAYS; ++i)
        data[i] = query(i);
    return 1;
}

/** @return A checksum of all misses, hit indices, distances and barycentric coordinates. */
__attribute__((export_name("bench"))) uint32_t bench(int rounds) {
    uint32_t digest = 7;
    for (int j = 0; j < rounds; ++j) {
        for (int i = 0; i < RAYS; ++i) {
            PhotoHit h;
            if (!photo_cast(&tree, data[i], &h)) {
                digest *= 53u;
                continue;
            }
            uint32_t raw[3];
            memcpy(raw, &h.t, sizeof(float));
            memcpy(raw + 1, &h.u, sizeof(float));
            memcpy(raw + 2, &h.v, sizeof(float));
            digest = (((digest * 101u + h.id) * 163u + raw[0]) * 71u + raw[1]) * 137u + raw[2];
        }
    }
    return digest;
}
#else
static bool compare(const PhotoMesh* mesh, int count) {
    /** A single flat leaf visits every triangle. The two paths share only
     * triangle intersection math, never AABB tests or traversal ordering. */
    PhotoNode all = {.count = mesh->count};
    PhotoMesh flat = *mesh;
    flat.nodes = &all;
    int hits = 0;
    for (int i = 0; i < count; i++) {
        PhotoRay r = query(i);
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
    PhotoMesh mesh;
    if (!generate(&mesh) || !compare(&mesh, 4096))
        return 1;
    for (int i = 0; i < COUNT; i += 3)
        points[i * 3].data.position = random_vector();
    if (!photo_refit(&mesh) || !compare(&mesh, 4096))
        return 2;
    free(mesh.nodes);
    free(mesh.ids);
    return 0;
}
#endif
