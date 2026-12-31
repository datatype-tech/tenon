#include "../effects.h"
#include "scene.h"
#include <math.h>

int32_t tenon_effects_begin(int64_t frame) {
    Frame* f = rt_frame(frame);
    if (!f)
        return 0;
    f->scene.volume_count = f->scene.smoke_count = f->scene.light_count = 0;
    return 1;
}

int32_t tenon_effects_put(int64_t frame, double x, double y, double z, double radius, double ax,
                          double ay, double az, double ratio, double r, double g, double b,
                          double density) {
    Frame* f = rt_frame(frame);
    if (!f || f->scene.volume_count >= MAX_VOLUMES ||
        !(fabs(x) <= 1e8 && fabs(y) <= 1e8 && fabs(z) <= 1e8 && radius > 0 && radius <= 1e4 &&
          ratio >= 0.01 && ratio <= 1 && fabs(ax) <= 1 && fabs(ay) <= 1 && fabs(az) <= 1 &&
          fabs(r) <= 1e6 && fabs(g) <= 1e6 && fabs(b) <= 1e6 && fabs(density) <= 1e4))
        return 0;
    Volume* dest = f->scene.volumes + f->scene.volume_count++;
    *dest = (Volume){{x, y, z, radius}, {ax, ay, az, ratio}, {r, g, b, density}};
    f->scene.smoke_count += density > 0;
    return 1;
}

int32_t tenon_effects_bound(int64_t frame, int32_t group, double x, double y, double z,
                            double squared_radius) {
    Frame* f = rt_frame(frame);
    if (!f || (unsigned)group >= MAX_VOLUMES / VOLUME_GROUP ||
        !(fabs(x) <= 1e8 && fabs(y) <= 1e8 && fabs(z) <= 1e8 && squared_radius >= 0 &&
          squared_radius <= 1e18))
        return 0;
    f->scene.bounds[group] = (Vec4){x, y, z, squared_radius};
    return 1;
}
