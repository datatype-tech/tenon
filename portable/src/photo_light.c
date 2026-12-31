#include "photo_light.h"
#include "photo_medium.h"
#include "render/dome.h"
#include "render/irradiance.h"

V3 photo_sky(V3 dir) {
    if (view.dome.image.width) {
        Vec4 v = dome_radiance(&view.dome, view.texels, (Vec4){dir.x, dir.y, dir.z, 0}, 0);
        return vec(v.x, v.y, v.z);
    }
    V3 c = scale(port_background(dir), 1.0f / 255);
    return multiply(c, c);
}

static V3 brdf(Paint m, V3 n, V3 eye, V3 light, float width) {
    V3 h = unit(add(eye, light));
    float nl = sat(dot(n, light)), nv = fmaxf(.0001f, dot(n, eye)), nh = sat(dot(n, h));
    float a = fmaxf(m.rough * m.rough, clampf(width * .35f, .003f, 1)), a2 = a * a;
    float b = nh * nh * (a2 - 1) + 1, d = a2 / (b * b);
    float g = .5f / fmaxf(.00001f, nl * sqrtf(nv * nv * (1 - a2) + a2) +
                                       nv * sqrtf(nl * nl * (1 - a2) + a2));
    V3 f = fresnel(m, dot(eye, h));
    return scale(add(diffuse(m, f), scale(f, d * g)), nl * .318309886f);
}

static V3 direct(const PhotoMesh* mesh, PhotoSurface h, V3 eye, Sequence s) {
    V3 result = h.paint.emission;
    for (int i = 0; i < view.lights; i++) {
        Lamp a = view.light[i];
        int dim = 16 + 4 * i;
        V3 l = scale(a.d, -1);
        float gain = 1 - .72f * view.overcast, far_t = 1e9f, spread = a.spread;
        if (a.kind) {
            V3 delta = sub(a.p, h.p);
            if (a.kind == 3) {
                V3 p = vec((uniform(s, dim) - .5f) * a.inner, (uniform(s, dim + 1) - .5f) * a.outer,
                           0);
                delta = add(delta, local_frame(a.d, p));
            }
            float d2 = dot(delta, delta);
            if (d2 > a.range2 || d2 < 1e-6f)
                continue;
            far_t = sqrtf(d2);
            l = scale(delta, 1 / far_t);
            spread /= far_t;
            gain = 1 / fmaxf(.01f, d2);
            float c = -dot(a.d, l);
            if (a.kind == 3)
                gain *= sat(c);
            if (a.kind == 2) {
                float t = sat((c - a.outer) / fmaxf(1e-6f, a.inner - a.outer));
                gain *= t * t * (3 - 2 * t);
            }
        }
        if (spread > 0) {
            V3 xy = disk(s, dim);
            l = unit(local_frame(l, vec(spread * xy.x, spread * xy.y, 1)));
        }
        if (gain <= 0 || dot(h.normal, l) <= 0 || dot(h.geometric, l) <= 0)
            continue;
        PhotoRay ray = {shifted(h), l, .00002f, far_t - .0002f, uniform(s, dim + 2)};
        V3 visibility = glass_shadow(mesh, ray, true);
        if (peak(visibility) > 0) {
            if (smoke_count)
                gain *= photo_medium(ray, NULL);
            V3 light = scale(multiply(a.energy, brdf(h.paint, h.normal, eye, l, spread)), gain);
            result = add(result, multiply(light, visibility));
        }
    }
    return result;
}

/** World-space diffuse irradiance can terminate an indirect path. The baked
 * fraction replaces the matching sky estimate, never the specular term. */
static V3 ambient(PhotoSurface h, Vec4 gi) {
    V3 n = h.normal;
    V3 sky;
    if (view.dome.image.width) {
        Vec4 d = dome_diffuse(&view.dome, (Vec4){n.x, n.y, n.z, 0});
        sky = vec(d.x, d.y, d.z);
    } else
        sky = photo_sky(n);
    return mix(sky, vec(gi.x, gi.y, gi.z), gi.w);
}
static Vec4 probes(PhotoSurface h) {
    V3 p = h.p, n = h.normal;
    return probe_light(&view.baked, view.texels, (Vec4){p.x, p.y, p.z, 0},
                       (Vec4){n.x, n.y, n.z, 0});
}
static V3 bounce(const PhotoMesh* mesh, PhotoSurface h, V3 l, Sequence s, float cone, float blur) {
    if (dot(h.geometric, l) <= 0)
        return black();
    PhotoRay ray = {shifted(h), l, .00002f, 1e9f, uniform(s, 7)};
    PhotoHit hit;
    if (!photo_cast(mesh, ray, &hit)) {
        /** A secondary direction represents a finite solid angle. Use the
         * corresponding HDR mip so a single sun texel cannot dominate it. */
        if (view.dome.image.width) {
            Vec4 v = dome_radiance(&view.dome, view.texels, (Vec4){l.x, l.y, l.z, 0}, blur);
            return photo_volume(ray, vec(v.x, v.y, v.z));
        }
        return photo_volume(ray, photo_sky(l));
    }
    PhotoSurface q = photo_surface(mesh, ray, hit, cone + hit.t / view.focal);
    s.hash ^= 0xb095f3cdu;
    V3 incoming = direct(mesh, q, scale(l, -1), s);
    V3 f = fresnel(q.paint, -dot(q.normal, l));
    V3 indirect = scale(multiply(diffuse(q.paint, f), ambient(q, probes(q))), q.ao);
    ray.far = hit.t;
    return photo_volume(ray, add(incoming, indirect));
}

/** Sample GGX visible normals, as in the full Bid path tracer. */
static V3 gloss(const PhotoMesh* mesh, PhotoSurface h, V3 eye, Sequence s, float cone) {
    V3 n = h.normal;
    float a = h.paint.rough * h.paint.rough, nv = fmaxf(.0001f, dot(n, eye));
    V3 v = unit(add(scale(eye, a), scale(n, (1 - a) * nv)));
    V3 x = cross(n, v);
    x = dot(x, x) < 1e-10f ? tangent(n) : unit(x);
    V3 p = disk(s, 4);
    float t = .5f * (1 + dot(n, v));
    float y = (1 - t) * sqrtf(sat(1 - p.x * p.x)) + t * p.y;
    V3 m =
        add(add(scale(x, p.x), scale(cross(v, x), y)), scale(v, sqrtf(sat(1 - p.x * p.x - y * y))));
    m = unit(add(scale(m, a), scale(n, (1 - a) * sat(dot(n, m)))));
    V3 l = sub(scale(m, 2 * dot(eye, m)), eye);
    float nl = dot(l, n);
    if (nl <= 0)
        return black();
    float gv = sqrtf(nv * nv * (1 - a * a) + a * a), gl = sqrtf(nl * nl * (1 - a * a) + a * a);
    float g = nl * (nv + gv) / fmaxf(1e-9f, nl * gv + nv * gl);
    V3 w = scale(fresnel(h.paint, dot(eye, m)), g);
    return multiply(w, bounce(mesh, h, l, s, cone, h.paint.rough * .62f));
}

static V3 shade(const Photo* image, PhotoSurface h, V3 eye, float cone, Sequence s) {
    V3 result = direct(&image->mesh, h, eye, s);
    V3 kd = diffuse(h.paint, fresnel(h.paint, dot(h.normal, eye)));
    V3 incoming = gloss(&image->mesh, h, eye, s, cone);
    if (peak(kd) > 0) {
        Vec4 gi = probes(h);
        V3 indirect =
            gi.w > 0 ? ambient(h, gi)
                     : bounce(&image->mesh, h, local_frame(h.normal, disk(s, 8)), s, cone, .49f);
        incoming = add(incoming, multiply(kd, indirect));
    }
    /** Bound secondary fireflies from sub-pixel highlights before filtering. */
    result = add(result, scale(incoming, h.ao * fminf(1, 12 / fmaxf(1, peak(incoming)))));
    return result;
}

V3 photo_shade(const Photo* image, PhotoRay ray, PhotoHit hit, Sequence s, PhotoPixel* guide) {
    float cone = (view.ortho ? 1 : hit.t) / view.focal;
    PhotoSurface h = photo_surface(&image->mesh, ray, hit, cone);
    guide->depth = hit.t;
    guide->normal = h.normal;
    guide->base = h.paint.base;
    V3 result = shade(image, h, scale(ray.dir, -1), cone, s);
    V3 filter = !h.entering && h.paint.transmit > 0 ? h.paint.absorption : black();
    float first = hit.t;
    V3 weight = white(), initial = ray.dir;
    for (int i = 0; i < 8 && h.paint.transmit > 0; ++i) {
        V3 step = glass_step(h, ray.dir, &ray);
        weight = multiply(weight, step);
        if (peak(weight) < .001f)
            break;
        s.hash = photo_hash(s.hash + (unsigned)i + 7);
        ray.threshold = uniform(s, 7);
        bool found = photo_cast(&image->mesh, ray, &hit);
        if (particle_count) {
            PhotoRay segment = ray;
            if (found)
                segment.far = hit.t;
            V3 source;
            float throughput = photo_medium(segment, &source);
            result = add(result, multiply(weight, source));
            weight = scale(weight, throughput);
        }
        if (!found) {
            result = add(result, multiply(weight, photo_sky(ray.dir)));
            break;
        }
        if (!view.ortho)
            cone += hit.t / view.focal;
        weight = glass_segment(weight, h, ray.dir, hit.t);
        h = photo_surface(&image->mesh, ray, hit, cone);
        result = add(result, multiply(weight, shade(image, h, scale(ray.dir, -1), cone, s)));
    }
    result = absorb(result, filter, first);
    if (view.fog > 0)
        result = mix(result, photo_sky(initial),
                     1 - expf(-view.fog * fmaxf(0, guide->depth - view.fog_start)));
    return result;
}
