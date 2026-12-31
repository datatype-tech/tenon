#include "trace.h"
#include "workers.h"
#include "sampling.h"

/** Resolve indirect and shadow changes outside the raw temporal history.
 * Depth and the estimated light without occlusion protect material edges.
 * A zero word excludes water, sky and mixed translucent samples. */
typedef struct {
    const uint32_t *color, *guide;
    ShadowKernel kernel;
} ShadowPass;

static void resolve_row(void* data, int y) {
    const ShadowPass* s = data;
    int w = screen.width, h = screen.height;
    for (int x = 0; x < w; x++) {
        int k = y * w + x;
        float z = screen.depth[k];
        if (z <= 0 || !s->guide[k]) {
            screen.pixels[k] = s->color[k];
            continue;
        }
        V3 reference = rgb(s->guide[k]);
        V3 own = sub(reference, rgb(s->color[k]));
        uint32_t group = s->guide[k] >> 24;
        int count = group > 128 ? 24 : s->kernel.neighbors;
        static const int offsets[24][2] = {{-1, 0},  {1, 0},  {0, -1},  {0, 1}, {-1, -1}, {-1, 1},
                                           {1, -1},  {1, 1},  {-2, 0},  {2, 0}, {0, -2},  {0, 2},
                                           {-2, -1}, {-2, 1}, {2, -1},  {2, 1}, {-1, -2}, {-1, 2},
                                           {1, -2},  {1, 2},  {-2, -2}, {2, 2}, {-2, 2},  {2, -2}};
        float mass = group > 128 ? 1.25f : s->kernel.center;
        V3 sum = scale(own, mass);
        for (int i = 0; i < count; ++i) {
            int u = x + offsets[i][0] * s->kernel.step, t = y + offsets[i][1] * s->kernel.step;
            if ((unsigned)u >= (unsigned)w || (unsigned)t >= (unsigned)h)
                continue;
            int n = t * w + u;
            float spatial = sat(1 - fabsf(z - screen.depth[n]) / (.026f * z));
            if (spatial <= 0 || (s->guide[n] >> 24) != group)
                continue;
            V3 other = rgb(s->guide[n]);
            V3 lost = sub(other, rgb(s->color[n]));
            V3 delta = sub(reference, other);
            float confidence = sat(1 - dot(delta, delta) / (44.f * 44.f));
            float radius = i < 4 ? 1.f : i < 12 || group > 129 ? .75f : .425f;
            float weight = radius * spatial * confidence;
            sum = add(sum, scale(lost, weight));
            mass += weight;
        }
        V3 result = sub(reference, scale(sum, 1 / mass));
        screen.pixels[k] = color(add(result, vec(.5f, .5f, .5f)));
    }
}

void trace_shadows(const uint32_t* source, const uint32_t* guide, ShadowKernel kernel) {
    ShadowPass s = {source, guide, kernel};
    port_parallel(screen.height, resolve_row, &s);
}
