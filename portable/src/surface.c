#include "optics.h"

typedef struct {
    float z;
    uint32_t color;
} Sample;
static Sample* opaque;
static size_t capacity;

bool port_optics_snapshot(void) {
    size_t n = (size_t)screen.width * screen.height;
    if (n > capacity) {
        Sample* next = realloc(opaque, n * sizeof(*opaque));
        if (!next)
            return false;
        opaque = next;
        capacity = n;
    }
    // Store linear Z once. The view is immutable throughout the water pass.
    float offset = view.ortho ? 1 : 0;
    for (size_t i = 0; i < n; i++) {
        float d = screen.depth[i];
        opaque[i] = (Sample){d > 0 ? 1 / d - offset : 1e10f, screen.pixels[i]};
    }
    return true;
}

void port_optics_release(void) {
    free(opaque);
    opaque = NULL;
    capacity = 0;
}

static V3 oriented(V3 p) {
    return vec(dot(p, view.right), dot(p, view.up), dot(p, view.forward));
}
static int project(V3 p) {
    if (p.z < port_near)
        return -1;
    float f = view.ortho ? view.focal : view.focal / p.z;
    float x = 0.5f * screen.width + p.x * f, y = 0.5f * screen.height - p.y * f;
    if (!(x >= 0 && x < screen.width && y >= 0 && y < screen.height))
        return -1;
    return (int)y * screen.width + (int)x;
}

V3 water_reflection(V3 p, V3 ray, V3 sky) {
    V3 origin = oriented(sub(p, view.eye)), d = oriented(ray);
    float step = 0.038f;
    for (int i = 0; i < 14; i++) {
        float lo = step;
        step = 1.49f * step + 0.063f;
        V3 q = add(origin, scale(d, step));
        int hit = project(q);
        if (hit < 0)
            break;
        if (q.z < opaque[hit].z)
            continue;
        // Reject a discontinuity instead of stretching silhouettes.
        for (int j = 0; j < 4; j++) {
            float t = 0.5f * (lo + step);
            V3 mid = add(origin, scale(d, t));
            int k = project(mid);
            if (k >= 0 && mid.z >= opaque[k].z) {
                step = t;
                hit = k;
                q = mid;
            } else
                lo = t;
        }
        float error = q.z - opaque[hit].z;
        float tolerance = 0.075f + 0.012f * q.z + 0.046f * step;
        float confidence = sat(1.5f - 1.5f * error / tolerance) * sat((step - 0.08f) * 4);
        int x = hit % screen.width, y = hit / screen.width;
        int edge = low(low(x, screen.width - 1 - x), low(y, screen.height - 1 - y));
        confidence *= sat((float)edge / (screen.height * 0.065f)) * sat((42 - step) * 0.052f);
        return mix(sky, rgb(opaque[hit].color), confidence);
    }
    return sky;
}

float water_transmission(V3 p, V3 ray, V3 absorption, int index, V3* water) {
    V3 origin = oriented(sub(p, view.eye)), d = oriented(ray);
    float gap = fmaxf(0, opaque[index].z - origin.z);
    float inv = 1 / fmaxf(0.26f, d.z);
    int k = project(add(origin, scale(d, fminf(1.28f, gap * inv))));
    if (k < 0 || opaque[k].z < origin.z)
        k = index;
    float path = fmaxf(0, opaque[k].z - origin.z) * inv;
    if (opaque[k].z < 9700) {
        V3 trans =
            vec(expf(-absorption.x * path), expf(-absorption.y * path), expf(-absorption.z * path));
        V3 bed = add(p, scale(ray, path));
        float t = view.time;
        float u = water_noise(bed.x * 1.86f - 0.4f * t, bed.z * 2.09f + 0.46f * t);
        float v = water_noise(bed.z * 2.4f - 0.3f * t, bed.x * 2.62f - 0.51f * t);
        float x = bed.x + 0.37f * u, z = bed.z + 0.31f * v;
        float l = sinf(x * 5.2f + z * 3.1f + 2.9f * t) + sinf(z * 7.1f - 3.5f * t) +
                  0.65f * sinf(x * 9.3f - z * 3.74f - 1.6f * t);
        float caustic = 1 + (0.67f * expf(-9 * l * l) - 0.10f) * sat((path - 0.1f) * 1.12f) *
                                (1 - view.overcast);
        V3 bottom = scale(rgb(opaque[k].color), caustic);
        *water = add(*water, multiply(sub(bottom, *water), trans));
    }
    return sat(1 - 4 * gap);
}
