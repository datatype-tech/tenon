#include "optics.h"
#include "panorama.h"

static float smooth(float a, float b, float x) {
    float q = sat((x - a) / (b - a));
    return q * q * (3 - 2 * q);
}
static unsigned hash(unsigned n) {
    n ^= n >> 16;
    n *= 0x7feb352du;
    n ^= n >> 15;
    n *= 0x846ca68bu;
    return n ^ (n >> 16);
}
float water_noise(float x, float z) {
    /** Signed, bounded input even for long-running games. */
    x = clampf(x, -1e8f, 1e8f);
    z = clampf(z, -1e8f, 1e8f);
    int i = (int)floorf(x), j = (int)floorf(z);
    float u = smooth(0, 1, x - i), v = smooth(0, 1, z - j);
    unsigned w = 137u * i + 7169u * j;
    float a = (hash(w) & 65535) * (1 - u) + (hash(w + 137) & 65535) * u;
    float b = (hash(w + 7169) & 65535) * (1 - u) + (hash(w + 7306) & 65535) * u;
    return (a * (1 - v) + b * v) / 65535;
}
static V3 ripple(V3 p, const Liquid* water, float footprint) {
    float x = p.x, z = p.z - view.time * water->flow;
    float t = view.time * 1.7f;
    /** Advect two crossing wave trains through a slowly varying current. */
    float u = water_noise(1.27f * x + 0.21f * t, 0.95f * z - 0.31f * t) - 0.5f;
    float v = water_noise(1.66f * z + 0.14f * t, 1.54f * x + 0.19f * t) - 0.5f;
    x += 0.43f * u + 0.16f * v;
    z += 0.37f * v - 0.11f * u;
    float a = sinf(2.32f * x + 3.82f * z + t) * (1 - smooth(0.15f, 0.9f, footprint));
    float b = sinf(-7.13f * x + 8.96f * z - 1.58f * t) * (1 - smooth(0.04f, 0.29f, footprint));
    V3 slope = vec(0.038f * a - 0.04f * b, 0, 0.054f * a + 0.047f * b);
    if (footprint < 0.1f) {
        float c = sinf(15.1f * x + 18.5f * z + 2.9f * t);
        float d = sinf(37 * x - 26.2f * z + 3.1f * t);
        V3 capillary = vec(0.023f * c + 0.018f * d, 0, 0.03f * c - 0.011f * d);
        slope = add(slope, scale(capillary, 1 - smooth(0.01f, 0.1f, footprint)));
    }
    if ((view.mode == 4 || view.mode == 5) && footprint < 0.076f) {
        float u = p.x * 2.42f, v = p.z * 2.42f;
        float i = floorf(u), j = floorf(v);
        float age = view.time * 2.65f + water_noise(i, j);
        age -= floorf(age);
        u -= i + 0.5f;
        v -= j + 0.5f;
        float r = sqrtf(u * u + v * v), d = r - age * 0.32f;
        float ring = 0.16f * sinf(d * 96) * expf(-470 * d * d) * (1 - age) / (r + 0.001f);
        slope = add(slope, scale(vec(u, 0, v), ring * (1 - smooth(0.016f, 0.076f, footprint))));
    }
    return scale(slope, sat(0.12f + 0.07f * view.wind));
}
static V3 curtain(V3 p, V3 n, const Liquid* water) {
    float height = fmaxf(0, water->level - p.y);
    float age = sqrtf(height * 0.20387f) - view.time;
    float x = p.x + 0.015f * sinf(height * 3.2f - 8.4f * view.time);
    float body = water_noise(x * 7.5f, age * 3.3f);
    float streak = water_noise(x * 2.72f + body * 0.24f, age * 3.1f);
    float spray = water_noise(x * 53, age * 6.7f);
    float air =
        smooth(0.14f, 0.95f, 0.21f * body + 0.14f * spray + 0.64f * streak + 0.072f * height);
    V3 white = mix(vec(115, 194, 198), vec(237, 252, 255), 0.3f * body + 0.7f * spray);
    V3 tinted = mix(scale(water->tint, 300), white, sat(0.51f * air + 0.29f * spray + 0.2f * body));
    return scale(tinted, 0.6f + 0.37f * fabsf(dot(n, view.sun)) + 0.16f * spray);
}

V3 port_optics(V3 p, V3 n, int object, float shadow) {
    const Liquid* water = view.water + object - 1;
    V3 delta = sub(view.eye, p);
    float dist = sqrtf(dot(delta, delta));
    V3 eye = view.ortho ? scale(view.forward, -1) : unit(delta);
    float haze = 1 - expf(-view.fog * fmaxf(0, dist - view.fog_start));
    if (water->kind == 3)
        return mix(scale(curtain(p, n, water), shadow * view.daylight), view.horizon, haze);
    if (dot(n, eye) < 0)
        n = scale(n, -1);
    float pixel = (view.ortho ? 1 : dist) / view.focal;
    float footprint = pixel / fmaxf(0.05f, dot(n, eye));
    V3 fine = unit(add(n, ripple(p, water, footprint)));
    if (dot(fine, eye) > 0.001f)
        n = fine;
    float facing = sat(dot(n, eye)), f = 1 - facing;
    float fresnel = 0.035f + 0.965f * f * f * f * f * f;
    V3 ray = sub(scale(n, 2 * facing), eye);
    V3 sky = mix(view.horizon, view.top, sat(1.44f * sqrtf(sat(ray.y))));
    if (view.dome.image.width)
        sky = panorama_sky(ray, 0.12f);
    V3 mirror = water_reflection(p, ray, sky);
    float crest = p.y - water->level;
    V3 base = scale(water->tint, 410 + 180 * n.x);
    float foam = water_wake(p, water);
    if (water->kind == 1) {
        base = mix(base, vec(24, 125, 134), sat(0.43f + crest * 0.63f + n.x * 0.74f));
        foam += smooth(0.28f, 0.74f, crest);
    } else {
        float d = p.z - water->impact;
        foam += expf(-0.4f * d * d - 0.17f * p.x * p.x);
    }
    float eta = 0.75019f;
    float k = 1 - eta * eta * (1 - facing * facing);
    V3 refracted = sub(scale(n, eta * facing - sqrtf(k)), scale(eye, eta));
    float edge = water_transmission(p, refracted, water->absorption, &base);
    foam = fmaxf(foam, 0.49f * edge);
    float glint = 1 / (1 + 720 * (1 - sat(dot(ray, view.sun))));
    V3 light = view.mode == 2 ? vec(255, 155, 70) : vec(213, 242, 255);
    if (view.stars >= 0)
        light = view.solar;
    V3 result = mix(scale(base, view.daylight), mirror, fresnel);
    result = add(result,
                 scale(light, (0.85f * glint + 5 * glint * glint) * shadow * (1 - view.overcast)));
    result = scale(result, shadow * (1 - view.overcast * 0.4f + view.flash * 0.79f));
    if (foam > 0.03f && footprint < 0.43f) {
        float x = p.x, z = p.z - water->flow * view.time;
        float b = water_noise(x * 5.7f, z * 5.7f) +
                  0.43f * water_noise(x * 21.5f, z * 21.5f - view.time * 0.39f);
        float weight = smooth(0.64f, 1.08f, b + foam * 0.32f) * smooth(0.03f, 0.65f, foam);
        result = mix(result, scale(vec(217, 248, 255), view.daylight),
                     weight * water->foam * (1 - smooth(0.08f, 0.43f, footprint)));
    }
    return mix(result, view.horizon, haze);
}
