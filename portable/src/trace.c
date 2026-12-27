#include "inspect.h"
#include "trace.h"
#include "optics.h"

// Alpha coverage is transmittance along the light segment. Recast from
// just beyond each closest sheet so a shared diagonal contributes once.
float trace_visibility(PhotoSurface h, V3 dir, float far_t) {
    PhotoRay ray = {shifted(h), dir, .00002f, far_t - .0002f, 0, true};
    if (!view.blended)
        return photo_cast(&world, ray, NULL) ? 0 : 1;
    float visibility = 1;
    for (int layer = 0; layer < 16; layer++) {
        PhotoHit hit;
        if (!photo_cast(&world, ray, &hit))
            break;
        visibility *= 1 - hit.alpha;
        if (visibility < .001f)
            return 0;
        ray.near = hit.t + fmaxf(.00001f, hit.t * .000002f);
    }
    return visibility;
}

bool trace_secondary(V3 origin, V3 dir, V3* light, float* distance) {
    PhotoRay ray = {origin, dir, .00008f, 1e9f, .5f, true};
    PhotoHit hit;
    if (!photo_cast(&world, ray, &hit))
        return false;
    *distance = hit.t;
    PhotoSurface q = photo_surface(&world, ray, hit, (view.ortho ? 1 : hit.t) / view.focal);
    *light = trace_lighting(q, scale(dir, -1), true, NULL);
    return true;
}

// Closest-hit visibility for opaque, cutout, translucent and water surfaces.
// Partial coverage advances along this ray, never by draw or object order.
PhotoRay port_camera_ray(float x, float y, float* forward) {
    V3 delta = add(scale(view.right, (x - .5f * screen.width) / view.focal),
                   scale(view.up, (.5f * screen.height - y) / view.focal));
    V3 start = view.ortho ? add(view.eye, delta) : view.eye;
    V3 d = view.ortho ? view.forward : unit(add(view.forward, delta));
    *forward = fmaxf(.00001f, dot(d, view.forward));
    return (PhotoRay){start, d, port_near / *forward, 1e9f, 0, false};
}

V3 trace_pixel(float x, float y, int tap, float* depth, ShadowLoss* loss) {
    EmitterSample sample;
    bool soft = tap >= 0 && loss;
    if (loss)
        *loss = (ShadowLoss){0};
    if (soft)
        sample = trace_emitter((uint32_t)x, (uint32_t)y, tap);
    float forward;
    PhotoRay ray = port_camera_ray(x, y, &forward);
    V3 d = ray.dir;
    V3 result = black();
    float throughput = 1;
    *depth = 0;
    for (int layer = 0; layer < 16; ++layer) {
        PhotoHit hit;
        if (!photo_cast(&world, ray, &hit)) {
            if (port_channel)
                return black();
            V3 sky = add(port_background(d), scale(vec(51, 77, 112), view.flash));
            return add(result, scale(sky, throughput));
        }
        float z = hit.t * forward;
        if (!layer)
            *depth = 1 / (z + view.ortho);
        float cone = (view.ortho ? 1 : hit.t) / view.focal;
        PhotoSurface h = photo_surface(&world, ray, hit, cone);
        if (port_channel)
            return port_attribute(h, hit, z);
        int water = world.points[world.faces[hit.id].a].tag >> 24;
        V3 eye = scale(d, -1), c;
        if (water) {
            float shadow = view.lights ? .65f + .35f * trace_visibility(h, view.sun, 1e9f) : 1;
            c = trace_quality == 2 ? port_optics(h.p, h.normal, water, shadow)
                                   : port_liquid(h.p, h.normal, eye, water);
        } else {
            // Only the first opaque receiver contributes to the spatial
            // guide. Reflections and translucent layers stay independent.
            bool guide = soft && !layer && h.opacity >= .999f;
            V3 lit = trace_lighting(h, eye, false, guide ? &sample : NULL);
            c = trace_tone(lit);
            float clear = view.fog > 0 ? expf(-view.fog * fmaxf(0, z - 2.6f)) : 1;
            if (guide) {
                loss->valid = true;
                if (peak(sample.blocked) > 0)
                    loss->amount = scale(sub(trace_tone(add(lit, sample.blocked)), c), clear);
            }
            if (view.fog > 0)
                c = mix(c, view.horizon, 1 - clear);
        }
        result = add(result, scale(c, throughput * h.opacity));
        throughput *= 1 - h.opacity;
        if (throughput < .001f)
            break;
        ray.near = hit.t + fmaxf(.00001f, hit.t * .000002f);
    }
    return result;
}
