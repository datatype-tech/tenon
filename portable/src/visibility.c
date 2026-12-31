#include "monitor.h"
#include "neural.h"
#include <stdio.h>
#include "inspect.h"
#include "trace.h"
#include "temporal.h"
#include "velocity.h"
#include "workers.h"
#include "reconstruct.h"
#include "gpu.h"
#include "scene_delta.h"
#include "particles.h"

PhotoMesh world;
int trace_quality;
bool trace_stationary, trace_unchanged;
int trace_idle;
uint32_t geometry_revision;
static PortView prior;
static Mapping applied[MAX_MATERIALS][MAP_COUNT];
static Texture textures[MAX_MATERIALS][MAP_COUNT];
static bool invalidated = true;
static bool hardware;

int32_t tenon_rt_interpolation(int64_t id, int32_t enabled) {
    if (id != 1 || (enabled != 0 && enabled != 1))
        return 0;
#ifndef __wasm__
    neural.interpolation_paused = !enabled;
#endif
    return 1;
}

int32_t tenon_rt_reset_history(int64_t id) {
    if (id != 1)
        return 0;
    invalidated = true;
    return 1;
}

/** Small continuous changes in an emissive lamp can keep sampling. An edit
 * to its base colour, a light jump or an abrupt flash invalidates all tiles.
 * Even a gentle pulse must keep tracing new rays until the scene is still. */
static bool compatible(bool geometry) {
    static int channel, anisotropy;
    /** Streaming a patch can renumber the whole mesh. Reconstruct static terrain
     * with camera motion and per-pixel depth even when vertex history is unavailable. */
    bool valid = channel == port_channel && (neural.active || geometry || velocity_ready()) &&
                 !invalidated && hardware == screen.hardware &&
                 trace_quality == tenon_port_option(EFFECTS);
    valid = valid && anisotropy == tenon_port_option(ANISOTROPY);
    anisotropy = tenon_port_option(ANISOTROPY);
    channel = port_channel;
    hardware = screen.hardware;
    if (neural.active && getenv("TENON_NGX_TRACE"))
        fprintf(stderr, "Tenon NGX: coherent=%d topology=%d velocity=%d cut=%d\n", valid, geometry,
                velocity_ready(), invalidated);
    invalidated = particle_count > 0 && !neural.active;
    valid = valid && !invalidated;
    bool moving = (view.mode && view.mode != 8 && view.wind != 0) || view.waters;
    if (!moving)
        prior.time = view.time;
    bool identical = !memcmp(&prior, &view, sizeof(view));
    trace_unchanged = identical;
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
    bool stable = valid && geometry && !memcmp(&prior, &view, sizeof(view));
    valid = trace_camera_change(&prior, valid && !port_channel, stable);
    memcpy(&prior, &view, sizeof(view));
    trace_idle = valid && identical ? low(1024, trace_idle + 1) : 0;
    return valid;
}

void port_forget_world(void) {
    port_workers_close();
    trace_release();
    motion_forget();
    free(world.ids);
    free(world.nodes);
    world = (PhotoMesh){0};
    invalidated = true;
}

static bool update(const Point* p, int used, const Face* f, int count, bool retained) {
    velocity_begin(used, !retained && !port_channel && !invalidated &&
                             (neural.active || (!view.ortho && tenon_port_option(ANTIALIAS) == 2)));
    bool same = (retained || motion_same(p, used, f, count)) && world.count == count;
    trace_stationary = compatible(same);
    world.points = p;
    world.faces = f;
    if (same)
        return true;
    uint32_t previous = geometry_revision++;
    if (count == world.count && count) {
        bool rebuild;
        if (!motion_refit(&world, previous, &rebuild))
            return false;
        if (!rebuild)
            return true;
    }
    free(world.ids);
    free(world.nodes);
    world = port_photo_mesh();
    if (!photo_build(&world))
        return false;
    motion_tree(&world);
    return true;
}

int port_resolve(const Point* points, int used, const Face* triangles, int count, bool retained) {
#ifndef __wasm__
    port_mark(SCENE_END);
#endif
    if (!update(points, used, triangles, count, retained)) {
        port_forget_world();
        return 0;
    }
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
        /** A synchronous device failure leaves the CPU cache at an older
         * camera. The next software frame must start without any history. */
        screen.hardware = trace_stationary = false;
        trace_idle = previous_view.age = 0;
        previous_view.fixed = false;
    }
    return port_trace_cpu();
}
