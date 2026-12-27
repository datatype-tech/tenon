#include "optics.h"
#include "trace.h"

// Reflections and transmission can see surfaces outside the camera's view.
// Ignore the water geometry itself when looking for the far interface.
V3 water_reflection(V3 p, V3 ray, V3 sky) {
    V3 light;
    float distance;
    return trace_secondary(p, ray, &light, &distance) ? trace_tone(light) : sky;
}

float water_transmission(V3 p, V3 ray, V3 absorption, V3* water) {
    V3 light;
    float path;
    if (!trace_secondary(p, ray, &light, &path))
        return 0;
    V3 trans = vec(expf(-absorption.x * path), expf(-absorption.y * path),
                   expf(-absorption.z * path));
    V3 bed = add(p, scale(ray, path));
    float t = view.time;
    float u = water_noise(bed.x * 1.86f - .4f * t, bed.z * 2.09f + .46f * t);
    float v = water_noise(bed.z * 2.4f - .3f * t, bed.x * 2.62f - .51f * t);
    float x = bed.x + .37f * u, z = bed.z + .31f * v;
    float l = sinf(x * 5.2f + z * 3.1f + 2.9f * t) + sinf(z * 7.1f - 3.5f * t) +
              .65f * sinf(x * 9.3f - z * 3.74f - 1.6f * t);
    float caustic = 1 + (.67f * expf(-9 * l * l) - .1f) * sat((path - .1f) * 1.12f) *
                            (1 - view.overcast);
    V3 bottom = scale(trace_tone(light), caustic);
    *water = add(*water, multiply(sub(bottom, *water), trans));
    return sat(1 - 4 * path);
}
