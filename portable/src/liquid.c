#include "optics.h"
#include "panorama.h"

/** The displaced position and analytic normal come from the same Bid spectrum
 * that the buoyancy solver samples. Add hull foam and the sun reflection here. */
V3 port_liquid(V3 p, V3 n, V3 eye, int object) {
    const Liquid* water = view.water + object - 1;
    float x = p.x, z = p.z - view.time * water->flow;
    if (water->kind == 3) {
        float elapsed = sqrtf(fmaxf(0, water->level - p.y) * 0.20387f) - view.time;
        float pulse =
            0.46f + 0.23f * sinf(x * 24 + elapsed * 18) + 0.18f * sinf(x * 9 - elapsed * 7);
        return scale(mix(scale(water->tint, 295), vec(197, 229, 239), sat(pulse + 0.19f)),
                     view.daylight);
    }
    float foam = water_wake(p, water);
    float slope = 0.042f * sinf(5 * x + 3.7f * z + view.time * 2.3f);
    n = unit(add(n, vec(slope, 0, slope * 0.61f)));
    float facing = sat(dot(n, eye));
    float fresnel = 1 - facing;
    fresnel = 0.035f + 0.965f * fresnel * fresnel * fresnel * fresnel * fresnel;
    V3 r = sub(scale(n, 2 * facing), eye);
    V3 mirror = mix(view.horizon, view.top, sat(1.44f * sqrtf(sat(r.y))));
    V3 base = scale(water->tint, 410.0f + 180.0f * n.x);
    if (water->kind == 1) {
        base =
            mix(base, vec(24, 125, 134), sat(0.43f + (p.y - water->level) * 0.63f + n.x * 0.74f));
        foam += sat((p.y - water->level - 0.41f) * 2.4f) * water->foam;
    } else {
        float distance = p.z - water->impact;
        foam += expf(-0.4f * distance * distance - 0.17f * p.x * p.x) * water->foam;
    }
    if (view.dome.image.width)
        mirror = panorama_sky(r, 0.12f);
    float glint = 1 / (1 + 245 * (1 - sat(dot(r, view.sun))));
    V3 light = view.mode == 2 ? vec(255, 143, 57) : vec(213, 242, 255);
    if (view.stars >= 0)
        light = view.solar;
    V3 result = mix(scale(base, view.daylight), mirror, fresnel);
    result =
        add(result, scale(light, (0.42f * glint + 2.2f * glint * glint) * (1 - view.overcast)));
    result = scale(result, 1 - view.overcast * 0.4f + view.flash * 0.79f);
    return mix(result, scale(vec(207, 243, 248), view.daylight), sat(foam));
}

float water_wake(V3 p, const Liquid* water) {
    float foam = 0;
    for (int i = 0; i < view.trails; ++i) {
        const Trail* w = view.wake + i;
        if (w->object != water->object)
            continue;
        float x = (p.x - w->x) * w->scale, z = (p.z - w->z) * w->scale;
        float u = 0.47f - x * w->dx - z * w->dz;
        if (u < 0 || u > 4.8f)
            continue;
        float v = z * w->dx - x * w->dz;
        float q = fabsf(v) - 0.35355f * u;
        float gain = w->power * sat(u * 3) * sat(1.36f - u * 0.283f);
        foam += gain * (expf(-q * q * 123) + 0.82f * expf(-v * v * 15) * sat(3 * u - 2));
    }
    return foam;
}
