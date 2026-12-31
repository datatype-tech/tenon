#include "render.h"
#include "render/scene.h"
#include <stdio.h>
#include <string.h>

#define CHECK(test)                                                                                \
    do {                                                                                           \
        if (!(test)) {                                                                             \
            fprintf(stderr, "line %d: %s\n", __LINE__, #test);                                     \
            return 1;                                                                              \
        }                                                                                          \
    } while (0)

static int surface(int64_t id, double transmission, double scale) {
    return tenon_rt_material(id, .5, .8, .3, 0, .4, transmission, 1.45, 0, 0, 0, 0, scale, 0, 0, 0,
                             0);
}

static int face(int64_t id, int object, int slot) {
    return tenon_rt_triangle(id, slot, object, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1,
                             0, 0, 0, 1, 0, 0, 0, 1, 0);
}

/** Invalid edits and incompatible projection scales preserve every vertex, even after cache hits. */
int main(void) {
    int64_t id = tenon_rt_create(0, -1);
    Frame* f = rt_frame(id);
    CHECK(id > 0 && f && tenon_rt_clear(id));
    CHECK(surface(id, 0, 1) == 0 && surface(id, 1, 1) == 1 && surface(id, 1, 2) == 2);
    CHECK(surface(id, .3, 1) == 3);
    f->scene.materials[1].maps[0].flags = MAP_BLEND;
    f->scene.materials[2].maps[2].flags = MAP_PROJECT;
    f->scene.materials[3].maps[4].flags = MAP_PROJECT;
    CHECK(face(id, 1, 0) && face(id, 1, 0) && face(id, 65, 0) && face(id, 7, 2));
    const uint64_t shade = f->shading;
    CHECK(tenon_rt_rebind(id, 1, 0) && f->shading == shade);
    CHECK(!tenon_rt_rebind(id, 0, 1) && !tenon_rt_rebind(id, 1, -1));
    CHECK(!tenon_rt_rebind(id, 1, 4) && !tenon_rt_rebind(id, 5, 0));
    CHECK(!tenon_rt_rebind(id, 7, 3) && !tenon_rt_rebind(id, 7, 0));
    CHECK(f->shading == shade && !f->bindings.count && f->used[0] == 3 && f->used[2] == 1);
    CHECK(!f->masked && f->scene.transmissive == 1);
    Vertex expected[12];
    memcpy(expected, f->vertices, sizeof(expected));
    for (unsigned i = 0; i < 6; ++i)
        expected[i].position.w = 1;
    CHECK(tenon_rt_rebind(id, 1, 1) && !memcmp(f->vertices, expected, sizeof(expected)));
    CHECK(f->bindings.count == 1 && f->used[0] == 1 && f->used[1] == 2 && f->shading == shade + 1);
    CHECK(f->masked && f->blended && f->scene.transmissive == 2);
    CHECK(tenon_rt_rebind(id, 65, 1) && tenon_rt_rebind(id, 1, 0));
    CHECK(f->used[1] == 1 && f->blended && f->scene.transmissive == 2);
    CHECK(tenon_rt_rebind(id, 65, 0) && !f->masked && !f->blended && f->scene.transmissive == 1);
    CHECK(tenon_rt_rebind(id, 1, 0) && face(id, 1, 0) && !tenon_rt_rebind(id, 1, 1));
    CHECK(tenon_rt_clear(id) && surface(id, 0, 1) == 0 && surface(id, 0, 1) == 1);
    CHECK(face(id, 6, 0) && face(id, 6, 1) && face(id, 9, 0) && face(id, 1, 1));
    CHECK(!tenon_rt_rebind(id, 6, 1) && tenon_rt_rebind(id, 1, 0));
    CHECK(f->vertices[3].position.w == 1 && f->vertices[9].position.w == 0);
    CHECK(f->bindings.count == 1 && f->bindings.spans[0].first == 3 &&
          f->bindings.spans[0].end == 4);
    CHECK(tenon_rt_clear(id) && !f->bindings.count);
    CHECK(surface(id, 0, 1) == 0 && surface(id, 0, 1) == 1);
    for (int i = 1; i <= 17; ++i)
        CHECK(face(id, i, 0));
    for (int i = 1; i <= 15; i += 2)
        CHECK(tenon_rt_rebind(id, i, 1));
    CHECK(f->bindings.count == BINDING_SPANS);
    CHECK(tenon_rt_rebind(id, 2, 1) && f->bindings.count == BINDING_SPANS - 1);
    CHECK(tenon_rt_rebind(id, 17, 1) && f->bindings.count == BINDING_SPANS);
    CHECK(tenon_rt_rebind(id, 3, 0) && f->bindings.count == BINDING_SPANS);
    CHECK(face(id, 18, 0) && face(id, 19, 0) && tenon_rt_rebind(id, 19, 1));
    CHECK(f->bindings.count > BINDING_SPANS);
    tenon_rt_destroy(id);
    CHECK(!tenon_rt_rebind(id, 1, 1));
    return 0;
}
