#include "draw.h"
#include "workers.h"

// The software rasterizer stores reciprocal forward depth. Thin-lens circle
// of confusion in screen pixels is aperture * focal * (1/z - 1/focus).
enum { TAPS = 20 };
typedef struct {
    float aperture, inverse, limit;
    V3 taps[TAPS];
} Kernel;
static uint32_t* snapshot;
static size_t capacity;

void port_lens_release(void) {
    free(snapshot);
    snapshot = NULL;
    capacity = 0;
}

static void defocus_row(void* data, int y) {
    const Kernel* k = data;
    const int w = screen.width, h = screen.height;
    for (int x = 0; x < w; ++x) {
        const int p = y * w + x;
        float coc = (screen.depth[p] - k->inverse) * k->aperture;
        float radius = fminf(fabsf(coc), k->limit);
        if (radius <= 0.65f)
            continue;
        V3 center = rgb(snapshot[p]);
        V3 result = multiply(center, center);
        float weight = 1;
        for (int i = 0; i < TAPS; ++i) {
            V3 v = k->taps[i];
            int u = x + (int)floorf(v.x * radius + 0.5f);
            int t = y + (int)floorf(v.y * radius + 0.5f);
            if ((unsigned)u >= w || (unsigned)t >= h)
                continue;
            int q = t * w + u;
            float neighbor = (screen.depth[q] - k->inverse) * k->aperture;
            // A sharp foreground silhouette must not smear onto the distant sky.
            float reach = coc > 0 && neighbor < coc ? radius : fabsf(neighbor);
            float amount = sat(reach - v.z * radius + 0.65f);
            V3 sample = rgb(snapshot[q]);
            result = add(result, scale(multiply(sample, sample), amount));
            weight += amount;
        }
        result = scale(result, 1 / weight);
        V3 value = vec(sqrtf(result.x), sqrtf(result.y), sqrtf(result.z));
        screen.pixels[p] =
            color(add(mix(center, value, sat(2 * (radius - 0.65f))), vec(0.5f, 0.5f, 0.5f)));
    }
}

bool port_defocus(void) {
    size_t n = (size_t)screen.width * screen.height;
    if (n > capacity) {
        uint32_t* next = realloc(snapshot, n * sizeof(*next));
        if (!next)
            return false;
        snapshot = next;
        capacity = n;
    }
    memcpy(snapshot, screen.pixels, n * sizeof(*snapshot));
    Kernel k = {.aperture = view.aperture * view.focal,
                .inverse = 1 / view.focus,
                .limit = fminf(14, screen.height * 0.022f)};
    for (int i = 0; i < TAPS; ++i) {
        float r = sqrtf((i + 0.5f) / TAPS), a = 2.39996323f * i;
        k.taps[i] = vec(cosf(a) * r, sinf(a) * r, r);
    }
    port_parallel(screen.height, defocus_row, &k);
    return true;
}
