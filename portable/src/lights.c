#include "trace.h"
#include "render/dome.h"
#include "render/irradiance.h"

// Rotate the sample pairs across neighboring pixels. The integer lattice
// gives every backend the same starting point, even with sparse ray tiles.
// Antithetic pairs keep the centroid fixed at 2, 4 and 8 taps.
EmitterSample trace_emitter(uint32_t x, uint32_t y, int tap) {
    // The two increments reduce low-frequency variation of a partially
    // blocked emitter after the local resolve, at spacings from 1 to 4.
    uint32_t a = (x * 47375u + y * 38237u) & 65535u;
    uint32_t b = (x * 29198u + y * 43899u) & 65535u;
    uint32_t step = (tap & 2 ? 32768u : 0u) + (tap & 4 ? 16384u : 0u);
    float side = tap & 1 ? -1.f : 1.f;
    float angle = (b + step / 2) * (6.28318530718f / 65536.f);
    float r = sqrtf((((a + step) & 65535u) + .5f) / 65536.f);
    // A quarter-turn for the second pair and the complementary
    // radial stratum for the other half of the sequence.
    float u = ((a ^ (tap & 4 ? 32768u : 0u)) + .5f) / 32768.f - 1;
    float v = ((b ^ (tap & 4 ? 32768u : 0u)) + .5f) / 32768.f - 1;
    return (EmitterSample){side * r * cosf(angle), side * r * sinf(angle),
                           side * (tap & 2 ? -v : u), side * (tap & 2 ? u : v), black()};
}

// Keep the smooth GGX lobe evaluated at the center. Distribute visibility
// over the emitter with one shadow ray per existing primary AA sample.
static V3 lamp_visibility(PhotoSurface h, Lamp a, V3 l, float far_t, const EmitterSample* s) {
    if (s && (a.kind == 3 || a.spread > 0)) {
        V3 offset = a.kind == 3
                        ? local_frame(a.d, vec(s->u * .5f * a.inner, s->v * .5f * a.outer, 0))
                        : local_frame(l, vec(s->dx * a.spread, s->dy * a.spread, 0));
        V3 delta = add(scale(l, a.kind ? far_t : 1), offset);
        if (a.kind)
            far_t = sqrtf(dot(delta, delta));
        l = unit(delta);
        if (dot(h.geometric, l) <= 0)
            return black();
    }
    return trace_visibility(h, l, far_t);
}

// GGX with a finite emitter width. A shadow segment stops at its source,
// including for point, spot and rectangular lights.
static V3 direct(PhotoSurface h, V3 eye, bool secondary, EmitterSample* sample) {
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
        V3 visibility = white();
        if (!a.kind || (trace_quality > 0 && !secondary))
            visibility = lamp_visibility(h, a, l, far_t, sample);
        bool guide = sample && (a.kind == 3 || a.spread > 0);
        if (peak(visibility) == 0 && !guide)
            continue;
        V3 half = unit(add(l, eye));
        float nh = sat(dot(n, half));
        float alpha = fmaxf(p.rough * p.rough, clampf(.35f * spread, .006f, 1));
        float a2 = alpha * alpha, b = 1 + nh * nh * (a2 - 1);
        float g = .5f / fmaxf(1e-6f, nl * sqrtf(nv * nv * (1 - a2) + a2) +
                                         nv * sqrtf(nl * nl * (1 - a2) + a2));
        V3 f = fresnel(p, dot(eye, half));
        V3 brdf = add(diffuse(p, f), scale(f, g * a2 / (b * b)));
        V3 light = multiply(scale(a.energy, gain * nl * .318309886f), brdf);
        if (guide)
            sample->blocked = add(sample->blocked, multiply(light, sub(white(), visibility)));
        sum = add(sum, multiply(light, visibility));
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

// HDR panoramas and low-frequency probe volumes miss small, moving
// occluders. Trace one cosine-weighted, finite segment per AA tap. Borrow
// the emitter disk rotated by a quarter turn and filter only missing fill.
static float contact(PhotoSurface h, const EmitterSample* s) {
    bool baked = view.baked.layout.width != 0;
    float radius = baked ? .46f : 1.2f;
    float z = sqrtf(sat(1 - s->dx * s->dx - s->dy * s->dy));
    V3 d = local_frame(h.geometric, vec(-s->dy, s->dx, z));
    PhotoRay ray = {shifted(h), d, .00008f, radius, .5f, true};
    PhotoHit hit;
    if (!photo_cast(&world, ray, &hit))
        return 0;
    int material = world.points[world.faces[hit.id].a].material;
    Paint p = view.paint[material];
    float solid = hit.alpha * (1 - p.transmit) * (1 - sat(peak(p.emission)));
    float falloff = 1 - hit.t / radius;
    return solid * falloff * falloff * (baked ? .58f : .82f);
}

V3 trace_lighting(PhotoSurface h, V3 eye, bool bounce, EmitterSample* sample) {
    Paint m = h.paint;
    float nv = sat(dot(h.normal, eye));
    V3 f = fresnel(m, nv);
    V3 lit = multiply(diffuse(m, f), indirect(h));
    if (sample && (view.dome.image.width || view.baked.layout.width) && m.transmit == 0 &&
        peak(lit) * h.ao > .003f) {
        V3 removed = scale(lit, contact(h, sample));
        sample->blocked = scale(removed, h.ao);
        lit = sub(lit, removed);
    }
    V3 dir = sub(scale(h.normal, 2 * nv), eye);
    V3 sky = black();
    if (view.dome.image.width) {
        Vec4 s = dome_radiance(&view.dome, view.texels, (Vec4){dir.x, dir.y, dir.z, 0}, m.rough);
        sky = vec(s.x, s.y, s.z);
    }
    if (!bounce && (m.transmit > 0 || m.metal > .2f || m.rough < .12f ||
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
        m.transmit == 0 && m.metal <= .2f && m.rough >= .48f) {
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
            V3 c = trace_lighting(q, scale(d, -1), true, NULL);
            sum = add(sum, scale(c, 1 - hit.t / 1.75f));
        }
        lit = add(lit, scale(multiply(diffuse(m, f), sum), .24f));
    }
    lit = add(lit, scale(multiply(f, sky), 1 - .48f * m.rough));
    lit = add(scale(lit, h.ao), direct(h, eye, bounce, sample));
    V3 tint = add(mix(white(), vec(.56f, .73f, .96f), view.overcast),
                  scale(vec(.51f, .69f, .9f), view.flash));
    if (sample)
        sample->blocked = multiply(sample->blocked, tint);
    return add(multiply(lit, tint), m.emission);
}
