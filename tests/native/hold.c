#include "hold.h"
#include "scene_delta.h"
#include "trace.h"
#include "velocity.h"
#include <stdio.h>

#define CHECK(condition)                                                                           \
    do {                                                                                           \
        if (!(condition)) {                                                                        \
            fprintf(stderr, "%d: %s\n", __LINE__, #condition);                                     \
            return 1;                                                                              \
        }                                                                                          \
    } while (0)

bool trace_unchanged = true;
int trace_quality = 1;
PhotoMesh world;
PortView view;
static const Writes affected = {.count = 1, .spans = {{0, 2}}};
const Writes* motion_faces(void) {
    return &affected;
}
MeshDelta motion_packet(void) {
    return (MeshDelta){.previous = 1};
}

int main(void) {
    Point before[6] = {0}, after[6];
    Face triangles[] = {{0, 1, 2}, {3, 4, 5}};
    PhotoNode extent = {.lo = {-1, -1, -3}, .hi = {5, 2, 2}};
    before[0].data.position = vec(-1, 0, 1);
    before[1].data.position = vec(1, -1, 0);
    before[2].data.position = vec(1, 1, 0);
    for (int i = 3; i < 6; i++)
        before[i].data.position = vec(2, 0, 0);
    memcpy(after, before, sizeof(after));
    after[0].data.position.z = .5f;
    /** A normal-only edit elsewhere in the same block must also relight. */
    after[4].data.normal = vec(0, 0, 1);
    world = (PhotoMesh){.points = after, .faces = triangles, .count = 2, .nodes = &extent};
    velocity_begin(6, true);
    velocity_capture(before, after, 0, 6);
    CHECK(velocity_ready());
    TraceGrid grid = {321, 179, 123, 69, 9};
    PhotoRay clear = {.start = {5, 0, 2}, .dir = {0, 0, -1}};
    hold_prepare(grid, true);
    HeldRay* sample = hold_slot(99, 51);
    CHECK(sample && !hold_matches(sample, clear));
    sample->hit = (PhotoHit){.id = 0, .t = 2};
    hold_prepare(grid, true);
    CHECK(hold_matches(sample, clear));
    /** A ray touching the stationary face edge, the old corner and the
     * normal-only edit must be inside the conservative envelope. */
    for (int i = 0; i < 6; i++) {
        PhotoRay ray = clear;
        ray.start = add(before[i].data.position, vec(0, 0, 1));
        CHECK(!hold_matches(sample, ray));
    }
    view.lights = 1;
    view.light[0].d = vec(1, 0, 0);
    CHECK(hold_matches(sample, clear)); /** Only the primary was saved. */
    sample->hit.id = HELD_LIGHT;
    CHECK(!hold_matches(sample, clear)); /** The sun can be occluded. */
    view.light[0].d = vec(-1, 0, 0);
    CHECK(hold_matches(sample, clear));
    view.light[0].kind = 1;
    view.light[0].p = vec(-3, 0, 0);
    CHECK(!hold_matches(sample, clear)); /** Point light with a shadow. */
    view.light[0].p = vec(5, 3, 0);
    CHECK(hold_matches(sample, clear));
    trace_unchanged = false;
    hold_prepare(grid, true);
    CHECK(!hold_matches(sample, clear));
    trace_unchanged = true;
    hold_prepare(grid, false);
    CHECK(!hold_slot(0, 0));
    hold_prepare(grid, true);
    CHECK(!hold_matches(hold_slot(0, 0), clear));
    /** Each sparsely traced tile has one and only one mutable cache slot. */
    HeldRay* first = hold_slot(0, 0);
    for (int j = 0; j < grid.rows; j++)
        for (int i = 0; i < grid.columns; i++) {
            HeldRay* slot = first + j * grid.columns + i;
            for (int y = j * grid.height / grid.rows; y < (j + 1) * grid.height / grid.rows; y++)
                for (int x = i * grid.width / grid.columns; x < (i + 1) * grid.width / grid.columns;
                     x++)
                    CHECK(hold_slot(x, y) == slot);
        }
    hold_prepare((TraceGrid){3840, 2160, 3840, 2160, 1}, true);
    CHECK(!hold_slot(0, 0));
    hold_release();
    velocity_drop();
    return 0;
}
