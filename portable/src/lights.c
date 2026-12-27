#include "draw.h"
#include "panorama.h"
#include "render/irradiance.h"

static float tone(float t) {
    t = fmaxf(t, 0);
    return 255.0f * sqrtf(t / (0.81f + t));
}
// Match world.frag on the photographic profile. Evaluate the interpolated
// normal at the sample and apply shadow visibility to the sun *before*
// adding local lights and emissions.
static V3 photographic(const Paint* paint, V3 pos, V3 n, V3 eye, float ao, float visible) {
    V3 white = vec(1, 1, 1), base = paint->base;
    float nv = sat(dot(n, eye)), rough = fmaxf(0.07f, paint->rough);
    float a2 = rough * rough * rough * rough;
    float k = (rough + 1) * (rough + 1) * 0.125f;
    V3 f0 = mix(vec(0.045f, 0.045f, 0.045f), base, paint->metal);
    V3 diffuse = scale(base, 1 - paint->metal * 0.68f);
    V3 f = mix(f0, white, powf(1 - nv, 5));
    V3 kd = scale(multiply(sub(white, f), base), 1 - paint->metal);
    Vec4 gi = probe_light(&view.baked, view.texels, (Vec4){pos.x, pos.y, pos.z, 0},
                          (Vec4){n.x, n.y, n.z, 0});
    V3 baked = scale(multiply(kd, vec(gi.x, gi.y, gi.z)), ao);
    V3 light;
    if (view.dome.image.width) {
        diffuse = kd;
        float shade = ao * (0.72f + 0.28f * visible);
        light = scale(panorama_light(paint, n, eye, f0), shade);
        if (gi.w > 0) {
            Vec4 sky = dome_diffuse(&view.dome, (Vec4){n.x, n.y, n.z, 0});
            V3 ambient = scale(multiply(kd, vec(sky.x, sky.y, sky.z)), shade);
            light = add(light, scale(sub(baked, ambient), gi.w));
        }
    } else {
        V3 ambient = mix(vec(.078f, .078f, .098f), vec(.31f, .36f, .47f), sat(n.y * .5f + .5f));
        light = scale(multiply(ambient, base),
                      view.daylight * view.daylight * ao * (0.68f + 0.32f * visible));
        light = mix(light, baked, gi.w);
    }
    for (int i = 0; i < view.lights; ++i) {
        const Lamp* lamp = view.light + i;
        V3 l = scale(lamp->d, -1);
        float gain = 1 - 0.72f * view.overcast;
        if (lamp->kind) {
            V3 delta = sub(lamp->p, pos);
            float d2 = fmaxf(1e-5f, dot(delta, delta));
            if (d2 >= lamp->range2)
                continue;
            l = scale(delta, 1 / sqrtf(d2));
            float falloff = 1 - d2 / lamp->range2;
            gain = falloff * falloff / (d2 + lamp->spread * lamp->spread + 0.015f);
            if (lamp->kind == 2) {
                float t =
                    sat((-dot(lamp->d, l) - lamp->outer) / fmaxf(1e-6f, lamp->inner - lamp->outer));
                gain *= t * t * (3 - 2 * t);
            }
            if (lamp->kind == 3)
                gain *= sat(-dot(lamp->d, l)) * lamp->inner * lamp->outer;
        }
        float nl = sat(dot(n, l));
        if (nl <= 0)
            continue;
        V3 h = unit(add(l, eye));
        float nh = sat(dot(n, h)), d = 1 + (a2 - 1) * nh * nh;
        float distribution = a2 / fmaxf(1e-5f, d * d);
        float masking = (nv * (1 - k) + k) * (nl * (1 - k) + k);
        V3 f = mix(f0, white, powf(1 - sat(dot(eye, h)), 5));
        V3 specular = scale(f, distribution / (4 * masking));
        if (i == 0)
            gain *= 0.08f + 0.92f * visible;
        V3 direct = multiply(add(diffuse, specular), lamp->energy);
        light = add(light, scale(direct, gain * nl * 0.31831f));
    }
    V3 tint = mix(white, vec(.56f, .73f, .96f), view.overcast);
    tint = add(tint, scale(vec(.51f, .69f, .9f), view.flash));
    V3 result = add(multiply(light, tint), paint->emission);
    return vec(tone(result.x), tone(result.y), tone(result.z));
}

V3 port_lit(const Paint* paint, V3 pos, V3 n, V3 eye, float ao, float visible) {
    if (pixel_lighting())
        return photographic(paint, pos, n, eye, ao, visible);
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
    bool mapped = water ? view.optics : pixel_lighting() || view.paint[material].texture != NULL;
    V3 light = mapped  ? n
               : water ? port_liquid(c->position, n, eye, water)
                       : port_lit(&view.paint[material], c->position, n, eye, 1, 1);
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
