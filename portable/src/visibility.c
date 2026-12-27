#include "visibility.h"
#include "gpu.h"
#include "optics.h"
#include "workers.h"
static Varying* projected;
static int projected_size;

enum { BUCKETS = 256 };
static int* next;
static int capacity;
void port_clear_order(void) {
    port_bands_close();
    port_alpha_close();
    port_optics_release();
    free(projected);
    projected = NULL;
    projected_size = 0;
    free(next);
    next = NULL;
    capacity = 0;
}

// Sort only into coarse depth buckets. Preserve submission order inside each
// bucket and leave per-pixel visibility to the depth test.
static int port_opaque(Pass* pass, bool parallel) {
    const Point* points = pass->points;
    const Varying* v = pass->vertices;
    const Face* faces = pass->faces;
    int count = pass->count;
    if (count > capacity) {
        int n = low(MAX_TRIANGLES, high(count, capacity * 2));
        int* data = realloc(next, n * sizeof(int));
        if (!data)
            return 0;
        capacity = n;
        next = data;
    }
    int head[2 * BUCKETS];
    const int bins = view.optics ? 2 * BUCKETS : BUCKETS;
    for (int i = 0; i < bins; ++i)
        head[i] = -1;
    const int opaque = count - view.transparent;
    for (int i = opaque - 1; i >= 0; --i) {
        Face f = faces[i];
        float depth = v[f.a].z + v[f.b].z + v[f.c].z;
        int k = (int)clampf(depth * 2, 0, BUCKETS - 1);
        if (view.optics && points[f.a].water)
            k += BUCKETS;
        next[i] = head[k];
        head[k] = i;
    }
    port_pass(pass, head, BUCKETS, next, parallel);
    if (view.optics) {
        if (!port_optics_snapshot())
            return 0;
        port_pass(pass, head + BUCKETS, BUCKETS, next, parallel);
    }
    if (view.transparent) {
        for (int i = opaque; i < count; ++i)
            next[i] = i + 1 < count ? i + 1 : -1;
        head[0] = opaque;
        port_pass(pass, head, 1, next, parallel);
    }
    return 1;
}

enum { CHUNK = 1024 };
static void prepare(void* data, int task) {
    Pass* pass = data;
    const Point* points = pass->points;
    if (task == 0) {
        port_draw_sky();
    } else if (task == 1) {
        for (int i = 0; i < pass->count; i++) {
            Face f = pass->faces[i];
            if (!points[f.a].water)
                port_shadow_triangle(&points[f.a].data, &points[f.b].data, &points[f.c].data,
                                     &view.paint[points[f.a].material]);
        }
    } else {
        int first = (task - 2) * CHUNK;
        int end = low(pass->used, first + CHUNK);
        for (int i = first; i < end; i++) {
            const Point* p = points + i;
            projected[i] = port_project(&p->data, p->material, p->water);
        }
    }
}

int port_resolve(const Point* points, int used, const Face* triangles, int count) {
    triangles = port_alpha(points, triangles, count);
    if (count && !triangles)
        return 0;
    screen.overlay = port_accelerate(points, used, triangles, count) == 1;
    if (screen.overlay) {
        memset(screen.pixels, 0, screen.width * screen.height * 4);
        return 1;
    }
    if (used > projected_size) {
        Varying* p = realloc(projected, used * sizeof(Varying));
        if (!p)
            return 0;
        projected = p;
        projected_size = used;
    }
    view.optics = view.waters > 0 && tenon_port_option(EFFECTS) == 2;
    Pass pass = {points, projected, triangles, used, count};
    port_shadow_begin();
    bool parallel = (screen.width * screen.height >= 48000 || used >= 12000) && port_workers();
    int tasks = 2 + (used + CHUNK - 1) / CHUNK;
    if (parallel)
        port_parallel(tasks, prepare, &pass);
    else
        for (int i = 0; i < tasks; i++)
            prepare(&pass, i);
    return port_opaque(&pass, parallel);
}
