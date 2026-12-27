#include "photo_scene.h"
#include "material.h"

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
    float ao = 1, alpha = 1;
    if (paint.texture) {
        Varying x = surface_point(a), y = surface_point(b), z = surface_point(c);
        // Convert the camera ray cone at the hit to a UV mip footprint.
        float pixels =
            area * fmaxf(.04f, fabsf(dot(ray.dir, ng))) / fmaxf(1e-14f, footprint * footprint);
        MaterialFace basis = face_basis(&paint, &x, &y, &z, fmaxf(pixels, 1e-10f));
        Vec4 uv = {a.u * i + b.u * j + c.u * k, a.v * i + b.v * j + c.v * k,
                   a.u1 * i + b.u1 * j + c.u1 * k, a.v1 * i + b.v1 * j + c.v1 * k};
        if (paint.texture->flags & MAP_BLEND)
            alpha = opacity(view.texels, paint.texture, paint.mapping, uv);
        ao = sample_material(&paint, &basis, uv, &n);
    }
    if (dot(ng, ray.dir) > 0)
        ng = scale(ng, -1);
    if (dot(n, ng) < 0)
        n = scale(n, -1);
    if (dot(n, ray.dir) > -0.0001f)
        n = ng;
    paint.rough = clampf(paint.rough, .055f, 1);
    return (PhotoSurface){paint, p, n, ng, ao, alpha};
}
