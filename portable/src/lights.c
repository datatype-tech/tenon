#include "trace.h"
#include "render/dome.h"
#include "render/irradiance.h"

// GGX with a finite emitter width. A shadow segment stops at its source,
// including for point, spot and rectangular lights.
static V3 direct(PhotoSurface h, V3 eye, bool secondary) {
    Paint p = h.paint;
    V3 n = h.normal, sum = black();
    float nv = fmaxf(.001f, dot(n, eye));
    for (int i = 0; i < view.lights; ++i) {
        const Lamp a = view.light[i];
        V3 l = scale(a.d, -1);
        float gain = 1 - .72f * view.overcast, far_t = 1e9f, spread = a.spread;
        if (a.kind) {
            V3 delta = sub(a.p, h.p);
            float d2 = dot(delta, delta);
            if (d2 >= a.range2 || d2 < 1e-8f)
                continue;
            far_t = sqrtf(d2);
            l = scale(delta, 1 / far_t);
            float k = 1 - d2 / a.range2;
            gain = k * k / (d2 + spread * spread + .015f);
            spread /= far_t;
            float c = -dot(a.d, l);
            if (a.kind == 3)
                gain *= sat(c) * a.inner * a.outer;
            if (a.kind == 2) {
                float t = sat((c - a.outer) / fmaxf(.00001f, a.inner - a.outer));
                gain *= t * t * (3 - 2 * t);
            }
        }
        float nl = dot(n, l);
        if (nl <= 0 || gain <= 0 || dot(h.geometric, l) <= 0)
            continue;
        if ((!a.kind || (trace_quality > 0 && !secondary)) && trace_shadow(h, l, far_t))
            continue;
        V3 half = unit(add(l, eye));
        float nh = sat(dot(n, half));
        float alpha = fmaxf(p.rough * p.rough, clampf(.35f * spread, .006f, 1));
        float a2 = alpha * alpha, b = 1 + nh * nh * (a2 - 1);
        float g = .5f / fmaxf(1e-6f, nl * sqrtf(nv * nv * (1 - a2) + a2) +
                                         nv * sqrtf(nl * nl * (1 - a2) + a2));
        V3 f = fresnel(p, dot(eye, half));
        V3 brdf = add(diffuse(p, f), scale(f, g * a2 / (b * b)));
        sum = add(sum, multiply(scale(a.energy, gain * nl * .318309886f), brdf));
    }
    return sum;
}

static V3 indirect(PhotoSurface h) {
    V3 n = h.normal;
    V3 ambient = scale(mix(vec(.075f, .075f, .1f), vec(.31f, .36f, .47f), sat(.5f + .5f * n.y)),
                       view.daylight * view.daylight);
    if (view.dome.image.width) {
        Vec4 sh = dome_diffuse(&view.dome, (Vec4){n.x, n.y, n.z, 0});
        ambient = vec(sh.x, sh.y, sh.z);
    }
    if (view.baked.layout.width) {
        Vec4 gi = probe_light(&view.baked, view.texels, (Vec4){h.p.x, h.p.y, h.p.z, 0},
                              (Vec4){n.x, n.y, n.z, 0});
        ambient = mix(ambient, vec(gi.x, gi.y, gi.z), gi.w);
    }
    return ambient;
}

V3 trace_lighting(PhotoSurface h, V3 eye, bool bounce) {
    Paint m = h.paint;
    float nv = sat(dot(h.normal, eye));
    V3 f = fresnel(m, nv);
    V3 lit = multiply(diffuse(m, f), indirect(h));
    V3 dir = sub(scale(h.normal, 2 * nv), eye);
    V3 sky = black();
    if (view.dome.image.width) {
        Vec4 s = dome_radiance(&view.dome, view.texels, (Vec4){dir.x, dir.y, dir.z, 0}, m.rough);
        sky = vec(s.x, s.y, s.z);
    }
    if (!bounce && (m.metal > .2f || m.rough < .12f ||
                    (trace_quality == 2 && m.rough < .48f && (nv < .6f || m.rough < .24f)))) {
        V3 reflection;
        float distance;
        bool hit =
            dot(dir, h.geometric) > 0 && trace_secondary(shifted(h), dir, &reflection, &distance);
        if (hit)
            sky = mix(sky, reflection, sat(1.2f - m.rough * 1.6f));
        else if (!view.dome.image.width)
            sky = photo_sky(dir);
    }
    if (!bounce && trace_quality == 2 && !view.baked.layout.width && !view.dome.image.width &&
        m.metal <= .2f && m.rough >= .48f) {
        V3 n = h.normal, sum = black();
        V3 t = unit(cross(n, fabsf(n.y) > .95f ? vec(0, 0, 1) : vec(0, 1, 0)));
        for (int j = 0; j < 4; ++j) {
            V3 side = j < 2 ? t : cross(n, t);
            V3 d = unit(add(scale(side, j % 2 ? 1 : -1), scale(n, .65f)));
            PhotoRay ray = {shifted(h), d, .00008f, 1.75f, .5f, true};
            PhotoHit hit;
            if (!photo_cast(&world, ray, &hit))
                continue;
            PhotoSurface q = photo_surface(&world, ray, hit, (view.ortho ? 1 : hit.t) / view.focal);
            V3 c = trace_lighting(q, scale(d, -1), true);
            sum = add(sum, scale(c, 1 - hit.t / 1.75f));
        }
        lit = add(lit, scale(multiply(diffuse(m, f), sum), .24f));
    }
    lit = add(lit, scale(multiply(f, sky), 1 - .48f * m.rough));
    lit = add(scale(lit, h.ao), direct(h, eye, bounce));
    V3 tint = add(mix(white(), vec(.56f, .73f, .96f), view.overcast),
                  scale(vec(.51f, .69f, .9f), view.flash));
    return add(multiply(lit, tint), m.emission);
}
