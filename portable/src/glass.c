#include "trace.h"

int32_t tenon_port_pattern(int32_t index, int32_t kind, double r, double g, double b,
                           double amount) {
    if (index < 0 || index >= view.materials || (unsigned)kind > 5 ||
        !(r >= 0 && r <= 1 && g >= 0 && g <= 1 && b >= 0 && b <= 1 && amount >= 0 && amount <= 1))
        return 0;
    Paint* p = &view.paint[index];
    if (!(p->scale > 0 && p->scale <= 1e4f))
        return 0;
    view.pattern[index] = (Pattern){vec(r, g, b), amount, kind};
    p->pattern = kind && amount > 0 ? &view.pattern[index] : NULL;
    return 1;
}

int32_t tenon_port_optics(int32_t index, double transmit, double ior) {
    if (index < 0 || index >= view.materials ||
        !(transmit >= 0 && transmit <= 1 && ior >= 1 && ior <= 4))
        return 0;
    Paint* p = &view.paint[index];
    double ratio = (ior - 1) / (ior + 1);
    p->f0 = (float)(ratio * ratio);
    p->transmit = (float)transmit;
    p->ior = (float)ior;
    view.blended |= transmit > 0;
    return 1;
}

int32_t tenon_port_absorption(int32_t index, double r, double g, double b) {
    if (index < 0 || index >= view.materials ||
        !(r >= 0 && g >= 0 && b >= 0 && r <= 1e20 && g <= 1e20 && b <= 1e20))
        return 0;
    view.paint[index].absorption = vec(r, g, b);
    return 1;
}

V3 absorb(V3 light, V3 sigma, float distance) {
    if (peak(sigma) <= 0)
        return light;
    return vec(light.x * expf(-sigma.x * distance), light.y * expf(-sigma.y * distance),
               light.z * expf(-sigma.z * distance));
}

V3 glass_segment(V3 light, PhotoSurface h, V3 out, float distance) {
    /** Entry by transmission or internal reflection keeps this segment in glass. */
    bool inside = h.entering == (dot(out, h.geometric) < 0);
    return inside ? absorb(light, h.paint.absorption, distance) : light;
}

static V3 tint(V3 c) {
    return vec(sat(c.x), sat(c.y), sat(c.z));
}

static V3 bend(V3 d, V3 n, float eta, bool* reflected) {
    float nv = sat(-dot(n, d));
    float k = 1 - eta * eta * (1 - nv * nv);
    *reflected = k < 0;
    if (*reflected)
        return add(d, scale(n, 2 * nv));
    return unit(add(scale(d, eta), scale(n, eta * nv - sqrtf(k))));
}

V3 glass_step(PhotoSurface h, V3 dir, PhotoRay* next) {
    Paint m = h.paint;
    float eta = h.entering ? 1 / m.ior : m.ior;
    bool reflect;
    V3 out = bend(dir, h.normal, eta, &reflect);
    if (dot(out, h.geometric) * (reflect ? 1 : -1) <= 0)
        out = bend(dir, h.geometric, eta, &reflect);
    /** The reflection lobe is already shaded. At total internal reflection
     * route the remaining transmission along the reflected ray as well. */
    float cosine = sat(-dot(dir, h.normal));
    float t = m.ior == 1 ? 0 : 1 - cosine;
    float gain = (1 - m.metal) * m.transmit * (1 - m.f0) * (1 - t * t * t * t * t);
    if (!reflect)
        h.geometric = scale(h.geometric, -1);
    *next = (PhotoRay){shifted(h), out, .00008f, 1e9f, .5f, true};
    return scale(h.entering && !reflect ? tint(m.base) : white(), gain);
}

V3 trace_glass(PhotoSurface h, V3 incoming) {
    V3 result = black(), weight = white();
    for (int i = 0; i < 8 && h.paint.transmit > 0; ++i) {
        PhotoRay ray;
        weight = multiply(weight, glass_step(h, incoming, &ray));
        if (peak(weight) < .001f)
            break;
        PhotoHit hit;
        if (!photo_cast(&world, ray, &hit))
            return add(result, multiply(weight, photo_sky(ray.dir)));
        weight = glass_segment(weight, h, ray.dir, hit.t);
        h = photo_surface(&world, ray, hit, (view.ortho ? 1 : hit.t) / view.focal);
        incoming = ray.dir;
        V3 radiance = trace_lighting(h, scale(incoming, -1), true, NULL);
        result = add(result, multiply(weight, radiance));
    }
    return result;
}

/** A finite shadow segment has fixed endpoints. Approximate its glass losses
 * along the straight segment, including coverage and one tint per entrance. */
V3 glass_shadow(const PhotoMesh* mesh, PhotoRay ray, bool stochastic) {
    if (!view.blended)
        return photo_cast(mesh, ray, NULL) ? black() : white();
    V3 light = white();
    float entry = 0;
    for (int layer = 0; layer < 16; ++layer) {
        PhotoHit hit;
        if (!photo_cast(mesh, ray, &hit))
            break;
        Face face = mesh->faces[hit.id];
        const Point* p = mesh->points;
        Paint m = view.paint[p[face.a].material];
        V3 through = black();
        if (m.transmit > 0) {
            V3 a = p[face.a].data.position;
            V3 g = cross(sub(p[face.b].data.position, a), sub(p[face.c].data.position, a));
            float gain = (1 - m.metal) * m.transmit * (1 - m.f0);
            if (dot(g, ray.dir) <= 0) {
                if (peak(m.absorption) > 0)
                    entry = hit.t;
                if (m.pattern || m.texture) {
                    m = photo_surface(mesh, ray, hit, (view.ortho ? 1 : hit.t) / view.focal).paint;
                    gain = (1 - m.metal) * m.transmit * (1 - m.f0);
                }
                through = scale(tint(m.base), gain);
            } else {
                through = scale(absorb(white(), m.absorption, hit.t - entry), gain);
            }
        }
        light = multiply(light, mix(white(), through, stochastic ? 1 : hit.alpha));
        if (peak(light) < .001f)
            return black();
        ray.near = hit.t + fmaxf(.00001f, hit.t * .000002f);
    }
    return light;
}
