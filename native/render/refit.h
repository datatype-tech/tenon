#ifndef TENON_REFIT_H
#define TENON_REFIT_H
#include "scene.h"
#include <math.h>

/** Refit only while triangles remain near their original leaves. A new
 * terrain cut or different scene may move a whole index range even when
 * its triangle count is unchanged. Compare with the last complete build. */
enum { REFIT_SAMPLES = 512 };
typedef struct {
    Vec4 position;
    float object, tolerance;
} RefitSample;

static inline float separation(Vec4 a, Vec4 b) {
    float x = a.x - b.x, y = a.y - b.y, z = a.z - b.z;
    return x * x + y * y + z * z;
}

static inline bool coherent(const Frame* f, RefitSample* samples, bool record) {
    unsigned stride = (f->triangles + REFIT_SAMPLES - 1) / REFIT_SAMPLES;
    unsigned moved = 0;
    for (unsigned i = 0; i < f->triangles; i += stride) {
        RefitSample* entry = samples + i / stride;
        const Vertex* v = f->vertices + 3 * i;
        if (record) {
            entry->position = v->position;
            entry->object = v->normal.w;
            entry->tolerance = 0.24f + 4 * fmaxf(separation(v->position, v[1].position),
                                                 separation(v->position, v[2].position));
        } else if (entry->object != v->normal.w ||
                   separation(v->position, entry->position) > entry->tolerance) {
            if (++moved >= 4)
                return false;
        }
    }
    return true;
}
#endif
