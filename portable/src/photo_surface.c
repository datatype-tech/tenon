#include "photo_scene.h"
#include "material.h"
#include "pattern.h"

static Varying surface_point(Corner c) {
    return (Varying){.position = c.position, .u = c.u, .v = c.v, .u1 = c.u1, .v1 = c.v1};
}
PhotoSurface photo_surface(const PhotoMesh* mesh, PhotoRay ray, PhotoHit hit, float footprint) {
    Face f = mesh->faces[hit.id];
    const Point* points = mesh->points;
    Corner a = points[f.a].data, b = points[f.b].data, c = points[f.c].data;
    const float i = 1 - hit.u - hit.v, j = hit.u, k = hit.v;
    V3 p = combine(a.position, b.position, c.position, i, j, k);
    V3 ng = cross(sub(b.position, a.position), sub(c.position, a.position));
    float area = sqrtf(dot(ng, ng));
    ng = unit(ng);
    V3 n = unit(combine(a.normal, b.normal, c.normal, i, j, k));
    if (dot(n, n) < 0.5f)
        n = ng;
    Paint paint = view.paint[points[f.a].material];
    float ao = 1;
    Vec4 uv = {0};
    if (paint.texture || paint.pattern) {
        uv = (Vec4){a.u * i + b.u * j + c.u * k, a.v * i + b.v * j + c.v * k,
                    a.u1 * i + b.u1 * j + c.u1 * k, a.v1 * i + b.v1 * j + c.v1 * k};
    }
    if (paint.texture) {
        Varying x = surface_point(a), y = surface_point(b), z = surface_point(c);
        /** Convert the camera ray cone at the hit to a UV mip footprint. */
        float pixels =
            area * fmaxf(.04f, fabsf(dot(ray.dir, ng))) / fmaxf(1e-14f, footprint * footprint);
        MaterialFace basis = face_basis(&paint, &x, &y, &z, fmaxf(pixels, 1e-10f));
        int limit = tenon_port_option(ANISOTROPY);
        if (limit > 1) {
            V3 e = sub(b.position, a.position), f = sub(c.position, a.position);
            e = sub(e, scale(ray.dir, dot(ray.dir, e)));
            f = sub(f, scale(ray.dir, dot(ray.dir, f)));
            float k = footprint / fmaxf(1e-14f, area * fmaxf(.04f, fabsf(dot(ray.dir, ng))));
            basis.cone = (MapCone){{b.u - a.u, b.v - a.v, b.u1 - a.u1, b.v1 - a.v1},
                                   {c.u - a.u, c.v - a.v, c.u1 - a.u1, c.v1 - a.v1},
                                   dot(f, f) * k * k,
                                   -dot(e, f) * k * k,
                                   dot(e, e) * k * k,
                                   limit};
        }
        ao = sample_material(&paint, &basis, uv, &n);
    }
    if (paint.pattern) {
        const Pattern* pat = paint.pattern;
        float t = grain_strength(pat->kind, paint.scale, p, n, vec(uv.x, uv.y, uv.z));
        paint.base = mix(paint.base, pat->tint, sat(t * pat->amount));
    }
    bool entering = dot(ng, ray.dir) <= 0;
    if (!entering)
        ng = scale(ng, -1);
    if (dot(n, ng) < 0)
        n = scale(n, -1);
    if (dot(n, ray.dir) > -0.0001f)
        n = ng;
    paint.rough = clampf(paint.rough, .055f, 1);
    return (PhotoSurface){paint, p, n, ng, ao, hit.alpha, entering};
}
