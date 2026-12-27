#include "trace.h"
#include "workers.h"
#include "reconstruct.h"
#include "gpu.h"

PhotoMesh world;
int trace_quality;
bool trace_stationary;
uint32_t geometry_revision;
static Point* vertices;
static Face* indices;
static int previous, last_count, refits;
static V3 eye, right, up;
static float focal;
static bool ortho;
static int atlas;

void port_forget_world(void) {
    port_workers_close();
    trace_release();
    free(vertices);
    free(indices);
    free(world.ids);
    free(world.nodes);
    vertices = NULL;
    indices = NULL;
    world = (PhotoMesh){0};
    previous = last_count = refits = 0;
    focal = 0;
}

// Never use a hash as proof of equality. This also catches changed UVs,
// skinning, page swaps and face order when the vertex count stays constant.
static bool unchanged(const Point* p, int used, const Face* f, int count) {
    if (!count)
        return !last_count;
    size_t v = used * sizeof(Point), t = count * sizeof(Face);
    if (previous == used && last_count == count && vertices && indices &&
        !memcmp(p, vertices, v) && !memcmp(f, indices, t))
        return true;
    if (previous != used || last_count != count || !vertices || !indices) {
        free(vertices);
        free(indices);
        vertices = malloc(v);
        indices = malloc(t);
    }
    previous = used;
    last_count = count;
    if (vertices && indices) {
        memcpy(vertices, p, v);
        memcpy(indices, f, t);
    }
    return false;
}

static bool update(const Point* p, int used, const Face* f, int count) {
    bool same = unchanged(p, used, f, count) && world.count == count;
    if (!count)
        last_count = 0;
    trace_stationary = same && focal == view.focal && view.ortho == ortho && view.atlas == atlas &&
                       !memcmp(&eye, &view.eye, sizeof(V3)) && !memcmp(&right, &view.right, sizeof(V3)) &&
                       !memcmp(&up, &view.up, sizeof(V3));
    eye = view.eye;
    right = view.right;
    up = view.up;
    focal = view.focal;
    ortho = view.ortho;
    atlas = view.atlas;
    world.points = p;
    world.faces = f;
    if (same)
        return true;
    ++geometry_revision;
    if (count == world.count && refits++ < 48)
        return photo_refit(&world);
    free(world.ids);
    free(world.nodes);
    world = port_photo_mesh();
    refits = 0;
    return photo_build(&world);
}

int port_resolve(const Point* points, int used, const Face* triangles, int count) {
    if (!update(points, used, triangles, count))
        return 0;
    trace_quality = tenon_port_option(EFFECTS);
    screen.overlay = false;
    if (screen.hardware) {
        int gpu = port_accelerate(points, used, triangles, count);
        if (gpu < 0)
            return 0;
        if (gpu > 0) {
#ifdef __wasm__
            screen.overlay = true;
            memset(screen.pixels, 0, screen.width * screen.height * 4);
#endif
            return 1;
        }
        screen.hardware = false;
    }
    return port_trace_cpu();
}
