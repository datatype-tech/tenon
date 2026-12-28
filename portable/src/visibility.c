#include "monitor.h"
#include "inspect.h"
#include "trace.h"
#include "temporal.h"
#include "workers.h"
#include "reconstruct.h"
#include "gpu.h"
#include "particles.h"

PhotoMesh world;
int trace_quality;
bool trace_stationary;
int trace_idle;
uint32_t geometry_revision;
static Point* vertices;
static Face* indices;
static int previous, last_count, refits;
static PortView prior;
static Mapping applied[MAX_MATERIALS][MAP_COUNT];
static Texture textures[MAX_MATERIALS][MAP_COUNT];
static bool invalidated = true;
static bool hardware;

int32_t tenon_rt_reset_history(int64_t id) {
    if (id != 1)
        return 0;
    invalidated = true;
    return 1;
}

// Small continuous changes in an emissive lamp can keep sampling. An edit
// to its base colour, a light jump or an abrupt flash invalidates all tiles.
// Even a gentle pulse must keep tracing new rays until the scene is still.
static bool compatible(bool geometry) {
    static int channel;
    bool valid = channel == port_channel && geometry && !invalidated &&
                 hardware == screen.hardware && trace_quality == tenon_port_option(EFFECTS);
    channel = port_channel;
    hardware = screen.hardware;
    invalidated = particle_count > 0;
    valid = valid && !invalidated;
    bool moving = (view.mode && view.mode != 8 && view.wind != 0) || view.waters;
    if (!moving)
        prior.time = view.time;
    bool identical = !memcmp(&prior, &view, sizeof(view));
    for (int i = 0; i < view.materials; i++) {
        const Paint* m = view.paint + i;
        V3 a = prior.paint[i].emission, b = m->emission;
        V3 d = sub(a, b);
        if (dot(d, d) < .012f * (dot(a, a) + dot(b, b) + .01f))
            prior.paint[i].emission = b;
        if (m->mapping && memcmp(applied[i], m->mapping, sizeof(applied[i]))) {
            memcpy(applied[i], m->mapping, sizeof(applied[i]));
            valid = false;
        }
        if (m->texture && memcmp(textures[i], m->texture, sizeof(textures[i]))) {
            memcpy(textures[i], m->texture, sizeof(textures[i]));
            valid = false;
        }
    }
    bool stable = valid && !memcmp(&prior, &view, sizeof(view));
    valid = trace_camera_change(&prior, valid && !port_channel, stable);
    memcpy(&prior, &view, sizeof(view));
    trace_idle = valid && identical ? low(1024, trace_idle + 1) : 0;
    return valid;
}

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
    invalidated = true;
}

// Never use a hash as proof of equality. This also catches changed UVs,
// skinning, page swaps and face order when the vertex count stays constant.
static bool unchanged(const Point* p, int used, const Face* f, int count) {
    if (!count)
        return !last_count;
    size_t v = used * sizeof(Point), t = count * sizeof(Face);
    if (previous == used && last_count == count && vertices && indices && !memcmp(p, vertices, v) &&
        !memcmp(f, indices, t))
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

static bool update(const Point* p, int used, const Face* f, int count, bool retained) {
    bool same = (retained || unchanged(p, used, f, count)) && world.count == count;
    if (!count)
        last_count = 0;
    trace_stationary = compatible(same);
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

int port_resolve(const Point* points, int used, const Face* triangles, int count, bool retained) {
#ifndef __wasm__
    port_mark(SCENE_END);
#endif
    if (!update(points, used, triangles, count, retained))
        return 0;
#ifndef __wasm__
    port_mark(BVH_END);
#endif
    port_probe_lens();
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
        // A synchronous device failure leaves the CPU cache at an older
        // camera. The next software frame must start without any history.
        screen.hardware = trace_stationary = false;
        trace_idle = previous_view.age = 0;
    }
    return port_trace_cpu();
}
