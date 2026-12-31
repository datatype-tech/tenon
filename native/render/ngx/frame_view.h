#ifndef TENON_NGX_FRAME_VIEW_H
#define TENON_NGX_FRAME_VIEW_H
#include "live.h"
#include "matrices.h"
#include <math.h>
#include <string.h>

/** Recover a rigid camera and the inverse projection from the exact matrices
 * supplied to ray reconstruction. All matrices use row vectors.
 * @param frame Current camera, using positive view depth.
 * @param p Unjittered matrices consumed by the bidirectional reprojection.
 */
static inline bool live_projection(const LiveFrame* frame, Projection* p) {
    const float* view = frame->view;
    const float* clip = frame->clip;
    if (!(frame->near_depth > 0 && frame->far_depth > frame->near_depth && clip[0] > 0 &&
          clip[5] > 0 && clip[10] > 0 && clip[14] < 0))
        return false;
    for (unsigned i = 0; i < 16; ++i)
        if (!isfinite(view[i]) || !isfinite(clip[i]))
            return false;
    memset(p, 0, sizeof(*p));
    memcpy(p->view.m, view, sizeof(p->view.m));
    memcpy(p->clip.m, clip, sizeof(p->clip.m));
    for (unsigned i = 0; i < 3; ++i) {
        for (unsigned j = 0; j < 3; ++j) {
            p->inverse_view.m[4 * j + i] = view[4 * i + j];
            p->inverse_view.m[12 + i] -= view[4 * i + j] * view[12 + j];
        }
    }
    p->inverse_view.m[15] = 1;
    p->inverse_clip.m[0] = p->half_width = 1.f / clip[0];
    p->inverse_clip.m[5] = p->half_height = 1.f / clip[5];
    if (clip[15] == 1 && clip[11] == 0) {
        p->inverse_clip.m[10] = 1.f / clip[10];
        p->inverse_clip.m[14] = -clip[14] / clip[10];
        p->inverse_clip.m[15] = 1;
    } else if (clip[15] == 0 && clip[11] == 1) {
        p->inverse_clip.m[11] = 1.f / clip[14];
        p->inverse_clip.m[14] = 1;
        p->inverse_clip.m[15] = -clip[10] / clip[14];
    } else {
        return false;
    }
    return true;
}

#endif
