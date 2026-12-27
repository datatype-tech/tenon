#include "trace.h"
#include "workers.h"
#include "sampling.h"

// Resolve the loss of light independently of the raw temporal history.
// Depth and the estimated light without occlusion protect material edges.
// A zero word excludes water, sky and mixed translucent samples.
typedef struct {
    const uint32_t *color, *loss;
    ShadowKernel kernel;
} ShadowPass;

static void resolve_row(void* data, int y) {
    const ShadowPass* s = data;
    int w = screen.width, h = screen.height;
    for (int x = 0; x < w; x++) {
        int k = y * w + x;
        float z = screen.depth[k];
        if (z <= 0 || !s->loss[k]) {
            screen.pixels[k] = s->color[k];
            continue;
        }
        V3 own = rgb(s->loss[k]);
        V3 reference = add(rgb(s->color[k]), own);
        static const int offsets[12][2] = {{-1, 0}, {1, 0}, {0, -1}, {0, 1}, {-1, -1}, {-1, 1},
                                           {1, -1}, {1, 1}, {-2, 0}, {2, 0}, {0, -2},  {0, 2}};
        float mass = s->kernel.center;
        V3 sum = scale(own, mass);
        for (int i = 0; i < s->kernel.neighbors; ++i) {
            int u = x + offsets[i][0] * s->kernel.step, t = y + offsets[i][1] * s->kernel.step;
            if ((unsigned)u >= (unsigned)w || (unsigned)t >= (unsigned)h)
                continue;
            int n = t * w + u;
            float spatial = sat(1 - fabsf(z - screen.depth[n]) / (.026f * z));
            if (spatial <= 0 || !s->loss[n])
                continue;
            V3 lost = rgb(s->loss[n]);
            V3 delta = sub(reference, add(rgb(s->color[n]), lost));
            float confidence = sat(1 - dot(delta, delta) / (44.f * 44.f));
            float weight = (i < 4 ? 1.f : .75f) * spatial * confidence;
            sum = add(sum, scale(lost, weight));
            mass += weight;
        }
        V3 result = sub(reference, scale(sum, 1 / mass));
        screen.pixels[k] = color(add(result, vec(.5f, .5f, .5f)));
    }
}

void trace_shadows(const uint32_t* source, const uint32_t* loss, ShadowKernel kernel) {
    ShadowPass s = {source, loss, kernel};
    port_parallel(screen.height, resolve_row, &s);
}
