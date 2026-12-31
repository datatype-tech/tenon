#include "geometry.h"
#include "mesh.h"
#include "rays.h"

static double pixels;
static int64_t stats[8];

int32_t tenon_mesh_view(int64_t frame, int32_t width, int32_t height, double detail) {
    if (frame != 1 || width != screen.width || height != screen.height ||
        !(detail >= 0 && detail <= 64 && view.focal > 0))
        return 0;
    memset(stats, 0, sizeof(stats));
    pixels = detail;
    return 2;
}
double tenon_mesh_budget(int64_t frame, int32_t height) {
    return frame == 1 ? (height ? screen.height : pixels) : -1;
}
int32_t tenon_mesh_record(int64_t frame, int32_t source, int32_t leaves, int32_t emitted,
                          int32_t simplified, int32_t animated, int32_t built, int32_t removed,
                          int32_t outside) {
    const int values[] = {source, leaves, emitted, simplified, animated, built, removed, outside};
    if (frame != 1 || removed > source)
        return 0;
    for (int i = 0; i < 8; ++i)
        if ((unsigned)values[i] > MAX_TRIANGLES)
            return 0;
    for (int i = 0; i < 8; ++i)
        stats[i] += values[i];
    return 1;
}
int64_t tenon_mesh_metric(int64_t frame, int32_t key) {
    if (frame != 1 || (unsigned)key > 8)
        return -1;
    return key == 8 ? port_count() : stats[key];
}

/** Lens vectors carry the half extents used by both cluster traversal and the
 * height-field priority queue. Camera rays use the normalized axes directly. */
double tenon_rays_camera(int64_t frame, int32_t previous, int32_t field) {
    if (frame != 1 || previous || (unsigned)field >= 20 || !(view.focal > 0))
        return 0;
    if (field == 3)
        return view.ortho;
    if (field == 16)
        return view.aperture;
    if (field == 17)
        return view.focus;
    if (field == 18)
        return port_near;
    if (field == 19)
        return 10000.0;
    if (field % 4 == 3 || field >= 16)
        return 0;
    V3 axes[] = {view.eye, view.right, view.up, view.forward};
    V3 v = axes[field / 4];
    if (field / 4 == 1)
        v = scale(v, 0.5f * screen.width / view.focal);
    if (field / 4 == 2)
        v = scale(v, 0.5f * screen.height / view.focal);
    return field % 4 == 0 ? v.x : field % 4 == 1 ? v.y : v.z;
}
