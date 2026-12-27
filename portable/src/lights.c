#include "draw.h"
#include "panorama.h"

static float tone(float t) {
    t = fmaxf(t, 0);
    return 255.0f * sqrtf(t / (0.81f + t));
}
V3 port_lit(const Paint* paint, V3 pos, V3 n, V3 eye, float ao) {
    V3 ambient = mix(vec(0.075f, 0.075f, 0.10f), vec(0.28f, 0.35f, 0.41f), sat(0.5f + n.y * 0.5f));
    V3 illumination = scale(ambient, ao * view.daylight * view.daylight), reflected = vec(0, 0, 0);
    if (view.dome.image.width)
        illumination = vec(0, 0, 0);
    float r = paint->rough;
    float exponent = 2 / (0.005f + r * r * r);
    for (int i = 0; i < view.lights; ++i) {
        const Lamp* light = view.light + i;
        V3 l = scale(light->d, -1);
        float gain = 1 - view.overcast * 0.78f;
        if (light->kind) {
            V3 delta = sub(light->p, pos);
            float dist = dot(delta, delta);
            if (dist > light->range2 || dist <= 0.000001f)
                continue;
            l = scale(delta, 1 / sqrtf(dist));
            float envelope = 1 - dist / light->range2;
            gain = envelope * envelope / (dist + light->spread * light->spread + 0.032f);
            if (light->kind == 2)
                gain *= sat((-dot(light->d, l) - light->outer) /
                            fmaxf(0.001f, light->inner - light->outer));
            if (light->kind == 3)
                gain *= sat(-dot(light->d, l)) * light->inner * light->outer;
        }
        float d = dot(l, n);
        if (d <= 0)
            continue;
        V3 e = scale(light->energy, gain * d * 0.31831f);
        illumination = add(illumination, e);
        float h = sat(dot(n, unit(add(eye, l))));
        float specular = 1 / (1 + exponent * (1 - h));
        reflected = add(reflected, scale(e, specular * specular * (0.25f + 0.04f * exponent)));
    }
    V3 result = multiply(illumination, scale(paint->base, 1 - paint->metal * 0.46f));
    V3 fresnel = mix(vec(0.048f, 0.048f, 0.048f), paint->base, paint->metal);
    result = add(result, multiply(fresnel, reflected));
    if (view.dome.image.width)
        result = add(result, scale(panorama_light(paint, n, eye, fresnel), ao));
    result = scale(result, 1 + view.flash * 0.74f);
    if (view.overcast > 0)
        result = multiply(result, mix(vec(1, 1, 1), vec(0.54f, 0.71f, 0.94f), view.overcast));
    result = add(result, paint->emission);
    return vec(tone(result.x), tone(result.y), tone(result.z));
}
Varying port_project(const Corner* c, int material, int water) {
    V3 delta = sub(c->position, view.eye),
       eye = view.ortho ? scale(view.forward, -1) : unit(scale(delta, -1));
    float z = dot(delta, view.forward);
    V3 n = c->normal;
    // A mapped surface needs the interpolated normal at its final UV.
    bool mapped = water ? view.optics : view.paint[material].texture != NULL;
    V3 light = mapped  ? n
               : water ? port_liquid(c->position, n, eye, water)
                       : port_lit(&view.paint[material], c->position, n, eye, 1);
    if (!mapped && view.fog > 0) {
        float haze = 1 - expf(-view.fog * fmaxf(0, z - 2.6f));
        light = mix(light, view.horizon, haze);
    }
    return (Varying){view.focal * dot(delta, view.right),
                     -view.focal * dot(delta, view.up),
                     z,
                     light,
                     port_shadow_point(c->position),
                     c->position,
                     c->u,
                     c->v,
                     c->u1,
                     c->v1};
}
