#include "inspect.h"
#include "trace.h"

V3 port_uv(PhotoHit hit, bool second) {
    Face f = world.faces[hit.id];
    const Corner* a = &world.points[f.a].data;
    const Corner* b = &world.points[f.b].data;
    const Corner* c = &world.points[f.c].data;
    float i = 1 - hit.u - hit.v, j = hit.u, k = hit.v;
    if (second)
        return vec(a->u1 * i + b->u1 * j + c->u1 * k, a->v1 * i + b->v1 * j + c->v1 * k, 0);
    return vec(a->u * i + b->u * j + c->u * k, a->v * i + b->v * j + c->v * k, 0);
}

/** The attribute views use the closest visible surface before applying
 * lighting, defocus, display transforms or any screen-space filters. */
V3 port_attribute(PhotoSurface h, PhotoHit hit, float z) {
    int face = hit.id;
    const Point* first = world.points + world.faces[face].a;
    float v;
    switch (port_channel) {
    case VIEW_ALBEDO: {
        V3 c = h.paint.base;
        return scale(vec(sqrtf(sat(c.x)), sqrtf(sat(c.y)), sqrtf(sat(c.z))), 255);
    }
    case VIEW_NORMAL:
        return scale(add(h.normal, vec(1, 1, 1)), 127.5f);
    case VIEW_DEPTH:
        v = 8 / (8 + z);
        break;
    case VIEW_ROUGHNESS:
        v = h.paint.rough;
        break;
    case VIEW_METALLIC:
        v = h.paint.metal;
        break;
    case VIEW_AO:
        v = h.ao;
        break;
    case VIEW_OBJECTS:
        return rgb(photo_hash(first->tag & 0xffffffu));
    case VIEW_MATERIALS:
        return rgb(photo_hash(first->material + 1u));
    case VIEW_UV0:
    case VIEW_UV1: {
        V3 uv = port_uv(hit, port_channel == VIEW_UV1);
        return scale(vec(uv.x - floorf(uv.x), uv.y - floorf(uv.y), 0), 255);
    }
    case VIEW_EMISSION:
        return trace_tone(h.paint.emission);
    case VIEW_OPACITY:
        v = h.opacity;
        break;
    default:
        return rgb(photo_hash((uint32_t)face + 1));
    }
    return scale(vec(255, 255, 255), v);
}
