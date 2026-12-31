/** Replay the incremental writes against an in-memory copy of all three
 * buffers. Compare every node against a complete bottom-up refit. */
#include "scene_delta.h"
#include "retained.h"
#include <stdio.h>

#define CHECK(x) do { if (!(x)) { fprintf(stderr, "%d: %s\n", __LINE__, #x); return 1; } } while (0)
enum { N = 8192 };
static Face faces[N], uploaded_faces[N];
static Point points[N * 3], uploaded_points[N * 3];
static PhotoNode exact[N * 2], uploaded_nodes[N * 2];
static Kept spans[512];
static int kept;

bool port_next_kept(int* cursor, Kept* out) {
    if (*cursor >= kept)
        return false;
    *out = spans[(*cursor)++];
    return true;
}
static void preserve(int first, int stop) {
    if (first < stop)
        spans[kept++] = (Kept){3 * first, first, 3 * (stop - first), stop - first};
}

static bool apply(MeshWrites w, const void* cpu, void* gpu, unsigned size) {
    unsigned end = 0;
    if (w.count > MAX_WRITES)
        return false;
    for (unsigned i = 0; i < w.count; i++) {
        PageSpan s = w.writes[i];
        if (s.start < end || !s.bytes || (s.start | s.bytes) % 4 || s.start + s.bytes > size)
            return false;
        end = s.start + s.bytes;
        memcpy((char*)gpu + s.start, (const char*)cpu + s.start, s.bytes);
    }
    return !memcmp(cpu, gpu, size);
}

int main(void) {
    for (int i = 0; i < N; i++) {
        int j = 3 * i;
        faces[i] = (Face){j, j + 1, j + 2};
        V3 p = vec(i % 64, i / 64, 0);
        points[j].data.position = p;
        points[j + 1].data.position = add(p, vec(.7f, 0, 0));
        points[j + 2].data.position = add(p, vec(0, .7f, 0));
    }
    PhotoMesh mesh = {.points = points, .faces = faces, .count = N};
    CHECK(!motion_same(points, N * 3, faces, N));
    CHECK(photo_build(&mesh));
    motion_tree(&mesh);
    PhotoMesh reference = mesh;
    reference.nodes = exact;
    unsigned bytes = mesh.nodes_used * sizeof(PhotoNode);
    memcpy(exact, mesh.nodes, bytes);
    memcpy(uploaded_nodes, exact, bytes);
    memcpy(uploaded_points, points, sizeof(points));
    memcpy(uploaded_faces, faces, sizeof(faces));
    for (int step = 1; step <= 128; step++) {
        int start = 0;
        kept = 0;
        /** Fragmented updates deliberately exceed the write list limit. */
        for (int i = (step * 31) % 29; i < N; i += step % 7 == 0 ? 30 : N) {
            preserve(start, i);
            points[i * 3].data.position.z = (float)step * .001f;
            if (step % 11 == 0) {
                Face old = faces[i];
                faces[i] = (Face){old.a, old.c, old.b};
            }
            start = i + 1;
        }
        preserve(start, N);
        if (step % 13 == 0)
            kept = 0; /** Untracked geometry takes the full refit path. */
        CHECK(!motion_same(points, N * 3, faces, N));
        bool rebuild = false;
        CHECK(motion_refit(&mesh, step, &rebuild) && !rebuild);
        CHECK(photo_refit(&reference) && !memcmp(mesh.nodes, exact, bytes));
        MeshDelta d = motion_packet();
        CHECK(d.previous == (unsigned)step);
        CHECK(apply(d.buffer[0], points, uploaded_points, sizeof(points)));
        CHECK(apply(d.buffer[1], faces, uploaded_faces, sizeof(faces)));
        CHECK(apply(d.buffer[2], exact, uploaded_nodes, bytes));
        if (step == 1)
            CHECK(d.buffer[0].count == 1 && d.buffer[0].writes[0].bytes == 3 * sizeof(Point) &&
                  d.buffer[1].count == 0 && d.buffer[2].count > 0);
        CHECK(motion_same(points, N * 3, faces, N));
    }
    /** A local change should not force periodic rebuilds. A bad spatial
     * permutation, however, must request a new split after a cost check. */
    bool degraded = false;
    kept = 0;
    for (int i = 0; i < 16; i++) {
        points[0].data.position.x = 1e6f + i;
        CHECK(!motion_same(points, N * 3, faces, N));
        CHECK(motion_refit(&mesh, i + 129, &degraded));
    }
    CHECK(degraded && !motion_packet().previous);
    CHECK(!motion_same(points, N * 3, faces, N - 1));
    CHECK(!motion_packet().previous);
    motion_forget();
    free(mesh.nodes);
    free(mesh.ids);
    return 0;
}
