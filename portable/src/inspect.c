#include "inspect.h"
#include "retained.h"
#include "trace.h"
#include "monitor.h"
#include <stdio.h>

int port_channel;
static float lens;
void port_probe_lens(void) {
    lens = !port_channel && tenon_port_option(FILTER) == 1 ? tenon_port_option(FILTER_GAIN) * .01f
                                                           : 0.f;
}
#ifdef __wasm__
#define EXPOSE(name) __attribute__((export_name(name)))
#else
#define EXPOSE(name)
#endif

EXPOSE("tenon_channel") int port_set_channel(int mode) {
    if ((unsigned)mode >= VIEW_COUNT)
        return 0;
    port_channel = mode;
    return 1;
}

#ifdef __wasm__
EXPOSE("tenon_retained") int port_retained(void) {
    return port_reused_faces();
}
EXPOSE("tenon_triangles") int port_triangles(void) {
    return world.count;
}
EXPOSE("tenon_nodes") int port_nodes(void) {
    return world.nodes_used;
}
EXPOSE("tenon_tree_depth") int port_tree_depth(void) {
    return world.depth;
}
EXPOSE("tenon_leaf_size") int port_leaf_size(void) {
    return world.leaf;
}
#endif

// Between frames the CPU owns the same triangles and BVH sent to the GPU.
// Trace the centre of a requested output pixel, with no jitter and no GPU
// readback. All callers get a value copy before the next simulation step.
EXPOSE("tenon_probe") const float* port_probe(int x, int y) {
    static float out[PROBE_VALUES];
    if ((unsigned)x >= (unsigned)screen.width || (unsigned)y >= (unsigned)screen.height)
        return NULL;
    // A game can unload an atlas while simulation advances without drawing.
    const Atlas* atlas = get_atlas(view.atlas);
    if (view.atlas && (!atlas || atlas->pending || atlas_pixels(atlas) != view.texels ||
                       atlas_size(atlas) != (uint32_t)view.texel_count ||
                       atlas->revision != view.texel_revision))
        return NULL;
    memset(out, 0, sizeof(out));
    out[0] = out[1] = -1;
    out[14] = world.count;
    out[15] = world.nodes_used;
    float forward;
    float px = x + .5f, py = y + .5f;
    if (lens > 0) {
        float u = 2 * px / screen.width - 1, v = 2 * py / screen.height - 1;
        float f = sat(1 - .5f * (u * u + v * v));
        float zoom = 1 - .38f * lens * f * f;
        px = (u * zoom + 1) * .5f * screen.width;
        py = (v * zoom + 1) * .5f * screen.height;
    }
    PhotoRay ray = port_camera_ray(px, py, &forward);
    PhotoHit hit;
    if (!photo_cast(&world, ray, &hit))
        return out;
    PhotoSurface h = photo_surface(&world, ray, hit, (view.ortho ? 1 : hit.t) / view.focal);
    out[0] = hit.id;
    out[1] = world.points[world.faces[hit.id].a].material;
    out[2] = hit.t * forward;
    out[3] = h.p.x;
    out[4] = h.p.y;
    out[5] = h.p.z;
    out[6] = h.normal.x;
    out[7] = h.normal.y;
    out[8] = h.normal.z;
    out[9] = h.paint.base.x;
    out[10] = h.paint.base.y;
    out[11] = h.paint.base.z;
    out[12] = h.paint.rough;
    out[13] = h.paint.metal;
    // Preserve the original sixteen values for existing Wasm consumers.
    out[16] = world.points[world.faces[hit.id].a].tag & 0xffffffu;
    out[17] = h.opacity;
    V3 uv = port_uv(hit, false), uv1 = port_uv(hit, true);
    out[18] = uv.x;
    out[19] = uv.y;
    out[20] = uv1.x;
    out[21] = uv1.y;
    out[22] = h.paint.emission.x;
    out[23] = h.paint.emission.y;
    out[24] = h.paint.emission.z;
    out[25] = h.ao;
    return out;
}

#ifndef __wasm__
static int px = -1, py = -1;
const char* const port_channels[VIEW_COUNT] = {
    "beauty",    "albedo",  "normal",    "depth", "roughness", "metallic", "ao",
    "triangles", "objects", "materials", "uv0",   "uv1",       "emission", "opacity"};

bool port_view_option(const char* key, const char* value) {
    if (!strcmp(key, "--trace")) {
        size_t n = strlen(value);
        if (port_trace_path || n <= 5 || strcmp(value + n - 5, ".json"))
            return false;
        port_trace_path = value;
        return true;
    }
    if (!strcmp(key, "--view")) {
        for (int i = 0; i < VIEW_COUNT; i++)
            if (!strcmp(value, port_channels[i]))
                return port_set_channel(i);
        return false;
    }
    char* end;
    long x = strtol(value, &end, 10);
    if (end == value || *end != ',' || x < 0 || x > 3839)
        return false;
    const char* start = end + 1;
    long y = strtol(start, &end, 10);
    if (start == end || *end || y < 0 || y > 2159)
        return false;
    px = (int)x;
    py = (int)y;
    return true;
}
bool port_probe_valid(int width, int height) {
    return px < width && py < height;
}
// The game may release its scene and textures before the window closes.
static float last_probe[PROBE_VALUES];
static bool sampled;
void port_sample_probe(void) {
    // Store a copy. The interactive pointer can issue more queries between
    // this frame and exit, reusing the Wasm-compatible return buffer.
    const float* p = px >= 0 ? port_probe(px, py) : NULL;
    sampled = p != NULL;
    if (sampled)
        memcpy(last_probe, p, sizeof last_probe);
}
void port_report_probe(void) {
    const float* p = last_probe;
    if (!sampled)
        return;
    printf("Tenon probe | %d,%d | triangles %.0f | nodes %.0f", px, py, p[14], p[15]);
    if (p[0] < 0) {
        puts(" | miss");
        return;
    }
    printf(" | triangle %.0f | material %.0f | depth %.6g | position %.6g %.6g %.6g"
           " | normal %.6g %.6g %.6g | albedo %.6g %.6g %.6g | roughness %.6g | metallic %.6g",
           p[0], p[1], p[2], p[3], p[4], p[5], p[6], p[7], p[8], p[9], p[10], p[11], p[12], p[13]);
    printf(" | object %.0f | opacity %.6g | uv0 %.6g %.6g | uv1 %.6g %.6g"
           " | emission %.6g %.6g %.6g | ao %.6g\n",
           p[16], p[17], p[18], p[19], p[20], p[21], p[22], p[23], p[24], p[25]);
}
#endif
