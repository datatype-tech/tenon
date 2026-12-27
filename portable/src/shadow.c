#include "trace.h"
#include "workers.h"

// Resolve the loss of light independently of the raw temporal history.
// Depth and the estimated light without occlusion protect material edges.
// A zero word excludes water, sky and mixed translucent samples.
typedef struct {
    const uint32_t *color, *loss;
    int step;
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
        V3 sum = scale(own, 2);
        float mass = 2;
        for (int j = -1; j <= 1; j++) {
            int t = y + j * s->step;
            if ((unsigned)t >= (unsigned)h)
                continue;
            for (int i = -1; i <= 1; i++) {
                int u = x + i * s->step;
                if ((!i && !j) || (unsigned)u >= (unsigned)w)
                    continue;
                int n = t * w + u;
                float spatial = sat(1 - fabsf(z - screen.depth[n]) / (.026f * z));
                if (spatial <= 0 || !s->loss[n])
                    continue;
                V3 lost = rgb(s->loss[n]);
                V3 delta = sub(reference, add(rgb(s->color[n]), lost));
                float confidence = sat(1 - dot(delta, delta) / (44.f * 44.f));
                float weight = (i && j ? .75f : 1.f) * spatial * confidence;
                sum = add(sum, scale(lost, weight));
                mass += weight;
            }
        }
        V3 result = sub(reference, scale(sum, 1 / mass));
        screen.pixels[k] = color(add(result, vec(.5f, .5f, .5f)));
    }
}

void trace_shadows(const uint32_t* source, const uint32_t* loss, int step) {
    ShadowPass s = {source, loss, step};
    port_parallel(screen.height, resolve_row, &s);
}
