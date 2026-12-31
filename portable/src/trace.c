#include "inspect.h"
#include "trace.h"
#include "velocity.h"
#include "hold.h"
#include "optics.h"

V3 trace_visibility(PhotoSurface h, V3 dir, float far_t) {
    PhotoRay ray = {shifted(h), dir, .00002f, far_t - .0002f, 0, true};
    return glass_shadow(&world, ray, false);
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

/** Closest-hit visibility for opaque, cutout, translucent and water surfaces.
 * Partial coverage advances along this ray, never by draw or object order. */
PhotoRay port_camera_ray(float x, float y, float* forward) {
    V3 delta = add(scale(view.right, (x - .5f * screen.width) / view.focal),
                   scale(view.up, (.5f * screen.height - y) / view.focal));
    V3 start = view.ortho ? add(view.eye, delta) : view.eye;
    V3 d = view.ortho ? view.forward : unit(add(view.forward, delta));
    *forward = fmaxf(.00001f, dot(d, view.forward));
    return (PhotoRay){start, d, port_near / *forward, 1e9f, 0, false};
}

V3 trace_pixel(float x, float y, int tap, float* depth, LightingDelta* change, V3* offset) {
    EmitterSample sample;
    bool soft = tap >= 0 && change;
    if (change)
        *change = (LightingDelta){0};
    if (soft)
        sample = trace_emitter((uint32_t)x, (uint32_t)y, tap);
    float forward;
    PhotoRay ray = port_camera_ray(x, y, &forward);
    V3 d = ray.dir;
    V3 result = black();
    HeldRay* saved = offset ? hold_slot((int)x, (int)y) : NULL;
    bool held = saved && hold_matches(saved, ray);
    if (held && saved->hit.id == HELD_LIGHT) {
        *depth = 1 / (saved->hit.t * forward);
        return saved->color;
    }
    float throughput = 1;
    *depth = 0;
    for (int layer = 0; layer < 16; ++layer) {
        PhotoHit hit;
        bool found;
        if (!layer && held) {
            hit = saved->hit;
            found = hit.id >= 0;
        } else {
            found = photo_cast(&world, ray, &hit);
            if (!layer && saved)
                saved->hit = found ? hit : (PhotoHit){.id = HELD_SKY};
        }
        if (!found) {
            if (port_channel)
                return black();
            V3 sky = add(port_background(d), scale(vec(51, 77, 112), view.flash));
            return add(result, scale(sky, throughput));
        }
        float z = hit.t * forward;
        if (!layer) {
            *depth = 1 / (z + view.ortho);
            if (offset && !held)
                *offset = velocity_hit(&world, hit);
        }
        float cone = (view.ortho ? 1 : hit.t) / view.focal;
        PhotoSurface h = photo_surface(&world, ray, hit, cone);
        if (port_channel)
            return port_attribute(h, hit, z);
        int water = world.points[world.faces[hit.id].a].tag >> 24;
        V3 eye = scale(d, -1), c;
        if (water) {
            float shadow =
                view.lights ? .65f + .35f * peak(trace_visibility(h, view.sun, 1e9f)) : 1;
            c = trace_quality == 2 ? port_optics(h.p, h.normal, water, shadow)
                                   : port_liquid(h.p, h.normal, eye, water);
        } else {
            /** Only the first opaque receiver contributes to the spatial
             * guide. Deeper hits cannot overwrite the primary guide. */
            bool guide = soft && !layer && h.opacity >= .999f;
            V3 lit = trace_lighting(h, eye, false, guide ? &sample : NULL);
            if (h.paint.transmit > 0) {
                lit = add(lit, trace_glass(h, ray.dir));
                if (!h.entering)
                    lit = absorb(lit, h.paint.absorption, hit.t);
            }
            c = trace_tone(lit);
            float clear = view.fog > 0 ? expf(-view.fog * fmaxf(0, z - view.fog_start)) : 1;
            if (guide) {
                change->valid = true;
                change->gloss = sample.gloss;
                if (dot(sample.blocked, sample.blocked) > 0)
                    change->amount = scale(sub(trace_tone(add(lit, sample.blocked)), c), clear);
            }
            if (view.fog > 0)
                c = mix(c, view.horizon, 1 - clear);
        }
        if (!layer && saved && !water && trace_quality < 2 && h.opacity == 1 &&
            !trace_reflective(h.paint, 0)) {
            saved->hit.id = HELD_LIGHT;
            saved->color = c;
        }
        result = add(result, scale(c, throughput * h.opacity));
        throughput *= 1 - h.opacity;
        if (throughput < .001f)
            break;
        ray.near = hit.t + fmaxf(.00001f, hit.t * .000002f);
    }
    return result;
}
