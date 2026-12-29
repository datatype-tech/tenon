#include "trace.h"
#include "render/dome.h"

// A uniform spherical cap in stretched view space gives GGX visible
// normals. Use an independent disk sequence for the wider reflection
// kernel. Small pixel-stable offsets break up regular diagonal patterns.
// Opposite AA taps have the same elevation and opposite azimuth.
static V3 glossy_ray(V3 n, V3 eye, float rough, const EmitterSample* s) {
    uint32_t jitter = (s->x * 0xa46d41cdu + s->y * 0x93fc5325u) * 0x9e3779b9u;
    jitter = (jitter ^ (jitter >> 21)) * 0x7feb352du;
    uint32_t shift = (s->tap & 2 ? 32768u : 0u) + (s->tap & 4 ? 16384u : 0u);
    uint32_t u = (s->x * 18309u + s->y * 39263u + shift + (jitter >> 21)) & 65535u;
    uint32_t b = (s->x * 28845u + s->y * 19686u + shift / 2 + (jitter & 1023u)) & 65535u;
    float r2 = (u + .5f) / 65536.f;
    float r = (s->tap & 1 ? -1 : 1) * sqrtf(r2);
    float angle = b * (6.28318530718f / 65536.f);
    float a = rough * rough;
    float nv = sat(dot(n, eye));
    V3 v = unit(add(scale(eye, a), scale(n, (1 - a) * nv)));
    float k = 1 + sat(dot(n, v));
    float width = sqrtf(fmaxf(0, k * (2 - k * r2)));
    V3 cap = local_frame(n, vec(r * cosf(angle) * width, r * sinf(angle) * width, 1 - k * r2));
    V3 h = add(v, cap);
    h = unit(add(scale(h, a), scale(n, (1 - a) * fmaxf(0, dot(h, n)))));
    return sub(scale(h, 2 * dot(eye, h)), eye);
}

V3 trace_specular(PhotoSurface h, V3 eye, float nv, V3 f, bool bounce, EmitterSample* s) {
    Paint m = h.paint;
    V3 dir = sub(scale(h.normal, 2 * nv), eye);
    V3 sky = black();
    if (view.dome.image.width) {
        Vec4 v = dome_radiance(&view.dome, view.texels, (Vec4){dir.x, dir.y, dir.z, 0}, m.rough);
        sky = vec(v.x, v.y, v.z);
    }
    if (bounce || !(m.transmit > 0 || m.metal > .2f || m.rough < .12f ||
                    (trace_quality == 2 && m.rough < .48f && (nv < .6f || m.rough < .24f))))
        return sky;
    bool glossy = s && m.transmit == 0 && m.rough >= .08f && m.rough < .75f;
    if (glossy) {
        s->gloss = m.rough < .2f ? 1u : 2u;
        if (!view.dome.image.width)
            sky = photo_sky(dir);
        dir = glossy_ray(h.normal, eye, m.rough, s);
    }
    V3 reflection;
    float distance;
    if (dot(dir, h.geometric) <= 0 || !trace_secondary(shifted(h), dir, &reflection, &distance))
        return (glossy || view.dome.image.width) ? sky : photo_sky(dir);

    V3 value = mix(sky, reflection, sat(1.2f - m.rough * 1.6f));
    if (glossy) {
        V3 delta = scale(multiply(f, sub(sky, value)), (1 - .48f * m.rough) * h.ao);
        s->blocked = add(s->blocked, delta);
    }
    return value;
}
