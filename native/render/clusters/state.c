#include "../../mesh.h"
#include "../scene.h"
#include <string.h>

/** The frame carries the camera and the latest selection counters for both
 * backends. No geometry decisions or vertex processing take place here. */
int32_t tenon_mesh_accelerated(void) {
#ifdef TENON_NATIVE_PREVIEW
    return 1;
#else
    return 0;
#endif
}

double tenon_mesh_budget(int64_t id, int32_t height) {
    Frame* f = rt_frame(id);
    if (!f)
        return -1;
    return height ? f->detail.height : f->detail.pixels;
}

int32_t tenon_mesh_record(int64_t id, int32_t source, int32_t leaves, int32_t emitted,
                          int32_t simplified, int32_t animated, int32_t built, int32_t removed,
                          int32_t outside) {
    Frame* f = rt_frame(id);
    int32_t counters[8] = {source, leaves, emitted, simplified, animated, built, removed, outside};
    if (!f || removed > source)
        return 0;
    for (int i = 0; i < 8; ++i)
        if ((unsigned)counters[i] > MAX_TRIANGLES)
            return 0;
    for (int i = 0; i < 8; ++i)
        f->detail.stats[i] += (uint64_t)counters[i];
    return 1;
}

int32_t tenon_mesh_view(int64_t id, int32_t width, int32_t height, double error) {
    Frame* f = rt_frame(id);
    if (!f || !f->camera_set || width < 1 || height < 1 || width > 8192 || height > 8192 ||
        !(error >= 0 && error <= 64))
        return 0;
    Detail* d = &f->detail;
    bool update =
        d->pixels != error || ((error > 0 || d->terrain) &&
                               (d->width != (unsigned)width || d->height != (unsigned)height ||
                                memcmp(&d->camera, &f->scene.current, sizeof(Camera))));
    d->width = width;
    d->height = height;
    d->pixels = error;
    d->camera = f->scene.current;
    return update ? 2 : 1;
}

int64_t tenon_mesh_metric(int64_t id, int32_t key) {
    Frame* f = rt_frame(id);
    if (!f || (unsigned)key > 8)
        return -1;
    return key == 8 ? f->triangles : f->detail.stats[key];
}
