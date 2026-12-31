#ifndef TENON_VULKAN_PROJECTION_H
#define TENON_VULKAN_PROJECTION_H
#include "../scene.h"
#include <math.h>
#include "../ngx/matrices.h"

/** The film camera encodes the field of view in the lengths of right and up. */
static inline bool projection(Camera camera, Projection* p) {
    Vec4 axes[] = {camera.right, camera.up, camera.forward};
    *p = (Projection){0};
    for (unsigned i = 0; i < 3; ++i) {
        Vec4 v = axes[i];
        float length = sqrtf(v.x * v.x + v.y * v.y + v.z * v.z);
        if (!(length > 0) || !isfinite(length))
            return false;
        if (i == 0)
            p->half_width = length;
        if (i == 1)
            p->half_height = length;
        p->view.m[i] = p->inverse_view.m[4 * i] = v.x / length;
        p->view.m[4 + i] = p->inverse_view.m[4 * i + 1] = v.y / length;
        p->view.m[8 + i] = p->inverse_view.m[4 * i + 2] = v.z / length;
        p->view.m[12 + i] =
            -(camera.origin.x * v.x + camera.origin.y * v.y + camera.origin.z * v.z) / length;
    }
    p->view.m[15] = p->inverse_view.m[15] = 1;
    p->inverse_view.m[12] = camera.origin.x;
    p->inverse_view.m[13] = camera.origin.y;
    p->inverse_view.m[14] = camera.origin.z;

    float near = camera.lens.z, far = camera.lens.w;
    if (!(near > 0 && far > near) || !isfinite(far))
        return false;
    bool ortho = camera.origin.w != 0;
    float factor = (ortho ? 1 : far) / (far - near);
    p->clip.m[0] = 1 / p->half_width;
    p->clip.m[5] = 1 / p->half_height;
    p->clip.m[10] = factor;
    p->clip.m[14] = -near * factor;
    p->clip.m[ortho ? 15 : 11] = 1;
    p->inverse_clip.m[0] = p->half_width;
    p->inverse_clip.m[5] = p->half_height;
    p->inverse_clip.m[ortho ? 10 : 11] = ortho ? 1 / factor : -1 / (near * factor);
    p->inverse_clip.m[14] = ortho ? near : 1;
    p->inverse_clip.m[15] = ortho ? 1 : 1 / near;
    return true;
}
#endif
