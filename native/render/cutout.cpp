#include <embree4/rtcore.h>
extern "C" {
#include "cutout.h"
}

/** Embree can group independent rays into an arbitrary number of lanes.
 * Filtering at candidate time preserves coplanar hits and early-out shadows. */
extern "C" void tenon_cutout(const RTCFilterFunctionNArguments* args) {
    const auto* f = static_cast<const Frame*>(args->geometryUserPtr);
    RTCHitN* hit = args->hit;
    unsigned n = args->N;
    for (unsigned i = 0; i < n; ++i) {
        if (args->valid[i] == 0)
            continue;
        const Vertex* p = f->vertices + RTCHitN_primID(hit, n, i) * 3;
        const auto material = static_cast<unsigned>(p->position.w);
        const Texture* t = f->scene.materials[material].maps;
        if (!(t->flags & MAP_ALPHA))
            continue;
        const Vec4 uv = map_barycentric(p, RTCHitN_u(hit, n, i), RTCHitN_v(hit, n, i));
        if (!covered(f->texels, t, f->scene.mapping[material], uv))
            args->valid[i] = 0;
    }
}
