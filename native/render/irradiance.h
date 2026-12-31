#ifndef TENON_IRRADIANCE_H
#define TENON_IRRADIANCE_H
#include "scene.h"
#include "rgbe.h"
#include <math.h>

static inline float probe_clamp(float x) {
    return x <= 0 ? 0 : x < 1 ? x : 1;
}

/** Keep in sync with shaders/irradiance.glsl. Reject neighbors behind
 * occluders, then combine the visible cosine lobes. Fade into the dynamic
 * environment over one cell at the boundary of the baked volume. */
static inline Vec4 probe_light(const BakedLight* volume, const uint32_t* atlas, Vec4 p, Vec4 n) {
    Vec4 color = {0, 0, 0, 0};
    if (!volume->layout.width || !atlas || volume->origin.w <= 0)
        return color;
    const Texture t = volume->layout;
    const Vec4 s = volume->inverse, o = volume->origin;
    const float x = (p.x - o.x) * s.x, y = (p.y - o.y) * s.y, z = (p.z - o.z) * s.z;
    if (!(x > 0 && y > 0 && z > 0 && x < t.width - 1 && y < t.height - 1 && z < t.flags - 1))
        return color;
    float edge = fminf(fminf(x, t.width - 1 - x),
                       fminf(fminf(y, t.height - 1 - y), fminf(z, t.flags - 1 - z)));
    int a = (int)x, b = (int)y, c = (int)z;
    float u = x - a, v = y - b, w = z - c;
    float sum = 0;
    for (int mask = 0; mask < 8; ++mask) {
        int i = mask & 1, j = (mask >> 1) & 1, k = mask >> 2;
        float weight = (i ? u : 1 - u) * (j ? v : 1 - v) * (k ? w : 1 - w);
        if (weight <= 1e-6f)
            continue;
        int index = a + i + t.width * (b + j + t.height * (c + k));
        const uint32_t* cell = atlas + t.offset + 8 * index;
        float dx = i - u, dy = j - v, dz = k - w;
        float rx = (cell[6 + (dx > 0)] & 255) * (2.0f / 255);
        float ry = ((cell[6 + (dy > 0)] >> 8) & 255) * (2.0f / 255);
        float rz = ((cell[6 + (dz > 0)] >> 16) & 255) * (2.0f / 255);
        float gx = fabsf(dx) - rx, gy = fabsf(dy) - ry, gz = fabsf(dz) - rz;
        float gap = gy > gz ? gy : gz;
        gap = gx > gap ? gx : gap;
        weight *= probe_clamp(1.3f - gap * 10);
        dx /= s.x;
        dy /= s.y;
        dz /= s.z;
        float cosine =
            (dx * n.x + dy * n.y + dz * n.z) / sqrtf(dx * dx + dy * dy + dz * dz + 1e-14f);
        float front = probe_clamp(0.55f + 0.7f * cosine);
        weight *= front * front;
        if (weight <= 1e-7f)
            continue;
        sum += weight;
        float axis[3] = {n.x, n.y, n.z};
        for (int lobe = 0; lobe < 3; lobe++) {
            float d = axis[lobe];
            uint32_t rgb = cell[lobe * 2 + (d < 0)];
            if (d == 0 || !rgb)
                continue;
            float gain = weight * d * d * rgbe_scale(rgb);
            color.x += (rgb & 255) * gain;
            color.y += ((rgb >> 8) & 255) * gain;
            color.z += ((rgb >> 16) & 255) * gain;
        }
    }
    if (sum <= 1e-5f)
        return color;
    color.x /= sum;
    color.y /= sum;
    color.z /= sum;
    edge = probe_clamp(edge);
    color.w = o.w * edge * edge * (3 - 2 * edge) * probe_clamp(sum * 20);
    return color;
}
#endif
