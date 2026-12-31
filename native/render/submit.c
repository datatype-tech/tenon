#include "../render.h"
#include "scene.h"
#include "projection.h"
#include <math.h>
#include <stdlib.h>

static bool vec_ok(Vec4 v, float lo, float hi) {
    return v.x >= lo && v.y >= lo && v.z >= lo && v.x <= hi && v.y <= hi && v.z <= hi;
}

static float length2(Vec4 v) {
    return v.x * v.x + v.y * v.y + v.z * v.z;
}
static bool unit(Vec4 v) {
    return fabsf(length2(v) - 1.0f) < 0.001f;
}

int32_t tenon_rt_camera(int64_t id, int32_t ortho, double ox, double oy, double oz, double rx,
                        double ry, double rz, double ux, double uy, double uz, double fx, double fy,
                        double fz, double aperture, double focus, double near_clip,
                        double far_clip) {
    Frame* f = rt_frame(id);
    Camera cam = {{ox, oy, oz, ortho},
                  {rx, ry, rz, 0},
                  {ux, uy, uz, 0},
                  {fx, fy, fz, 0},
                  {aperture, focus, near_clip, far_clip}};
    if (!f || (ortho != 0 && ortho != 1) || !vec_ok(cam.origin, -1e6f, 1e6f) ||
        !unit(cam.forward) || !vec_ok(cam.right, -1e5f, 1e5f) || !vec_ok(cam.up, -1e5f, 1e5f) ||
        length2(cam.right) < 1e-12f || length2(cam.up) < 1e-12f ||
        !(aperture >= 0 && aperture <= 1e4 && focus > 0 && focus <= 1e6 && near_clip >= 0.000001 &&
          far_clip > near_clip && far_clip <= 1e7))
        return 0;
    f->scene.current = cam;
    f->camera_set = true;
    return 1;
}

int32_t tenon_rt_sky(int64_t id, double zr, double zg, double zb, double hr, double hg, double hb,
                     double gr, double gg, double gb) {
    Frame* f = rt_frame(id);
    Vec4 z = {zr, zg, zb, 0}, h = {hr, hg, hb, 0}, g = {gr, gg, gb, 0};
    if (!f || !vec_ok(z, 0, 1e4f) || !vec_ok(h, 0, 1e4f) || !vec_ok(g, 0, 1e4f))
        return 0;
    f->scene.zenith = z;
    f->scene.horizon = h;
    f->scene.ground = g;
    return 1;
}

int32_t tenon_rt_light(int64_t id, int32_t kind, double px, double py, double pz, double dx,
                       double dy, double dz, double r, double g, double b, double range,
                       double spread, double inner, double outer) {
    Frame* f = rt_frame(id);
    Light light = {
        {px, py, pz, kind}, {dx, dy, dz, spread}, {r, g, b, range}, {inner, outer, 0, 0}};
    if (!f || f->scene.light_count == MAX_LIGHTS || kind < 0 || kind > 3 ||
        !vec_ok(light.position, -1e6f, 1e6f) || !vec_ok(light.energy, 0, 1e6f) ||
        !unit(light.direction) || !(range > 0 && range <= 1e6 && spread >= 0 && spread <= 1e5) ||
        (kind == 3 && !(inner > 0 && inner <= 1e5 && outer > 0 && outer <= 1e5)) ||
        (kind == 2 && !(inner <= 1 && outer >= -1 && inner > outer)))
        return 0;
    f->scene.lights[f->scene.light_count++] = light;
    return 1;
}

int32_t tenon_rt_triangle(int64_t id, int32_t material, int32_t object, double ax, double ay,
                          double az, double bx, double by, double bz, double cx, double cy,
                          double cz, double anx, double any, double anz, double bnx, double bny,
                          double bnz, double cnx, double cny, double cnz, double pax, double pay,
                          double paz, double pbx, double pby, double pbz, double pcx, double pcy,
                          double pcz) {
    Frame* f = rt_frame(id);
    if (!f || material < 0 || (uint32_t)material >= f->material_count || object <= 0 ||
        object > 16777215 || f->triangles == MAX_TRIANGLES)
        return 0;
    Vertex vertices[3] = {
        {{ax, ay, az, material}, {anx, any, anz, object}, {pax, pay, paz, 0}, {ax, ay, az, 0}},
        {{bx, by, bz, material}, {bnx, bny, bnz, object}, {pbx, pby, pbz, 0}, {bx, by, bz, 0}},
        {{cx, cy, cz, material}, {cnx, cny, cnz, object}, {pcx, pcy, pcz, 0}, {cx, cy, cz, 0}}};
    for (unsigned i = 0; i < 3; i++) {
        if (!unit(vertices[i].normal) || !vec_ok(vertices[i].position, -1e6f, 1e6f) ||
            !vec_ok(vertices[i].previous, -1e6f, 1e6f))
            return 0;
    }
    /** Reject triangles that collapse when converted to the actual float vertex format. */
    ax = vertices[0].position.x;
    ay = vertices[0].position.y;
    az = vertices[0].position.z;
    bx = vertices[1].position.x;
    by = vertices[1].position.y;
    bz = vertices[1].position.z;
    cx = vertices[2].position.x;
    cy = vertices[2].position.y;
    cz = vertices[2].position.z;
    double x = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
    double y = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    double z = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (!(x * x + y * y + z * z > 1e-22))
        return 2;
    if (f->capacity == f->triangles) {
        uint32_t capacity = f->capacity ? f->capacity * 2 : 128;
        Vertex* v = realloc(f->vertices, capacity * 3 * sizeof(*v));
        if (!v)
            return 0;
        f->vertices = v;
        f->capacity = capacity;
    }
    for (unsigned i = 0; i < 3; i++)
        f->vertices[3 * f->triangles + i] = vertices[i];
    /** Only a triangle that survived validation can activate a material. A declaration
     * may exist solely to supply a map, even if it has transmissive or masked parameters. */
    if (!f->used[material]++) {
        const Material* m = &f->scene.materials[material];
        f->scene.transmissive += m->surface.x > 0 && m->color.w < 1;
        f->masked |= (m->maps[0].flags & MAP_ALPHA) != 0;
        f->blended |= (m->maps[0].flags & MAP_BLEND) != 0;
    }
    f->triangles++;
    f->dirty = true;
    return 1;
}

double tenon_rt_chart(int64_t id, int32_t material) {
    const Frame* frame = rt_frame(id);
    if (!frame || (uint32_t)material >= frame->material_count)
        return 0;
    const Material* m = frame->scene.materials + material;
    return needs_chart(m->maps) ? m->surface.w : 0;
}

int32_t tenon_rt_coordinates(int64_t id, double ax, double ay, double az, double bx, double by,
                             double bz, double cx, double cy, double cz) {
    Frame* frame = rt_frame(id);
    Vec4 uvw[3] = {{ax, ay, az, 0}, {bx, by, bz, 0}, {cx, cy, cz, 0}};
    if (!frame || !frame->triangles || !frame->dirty)
        return 0;
    for (int i = 0; i < 3; ++i)
        if (!vec_ok(uvw[i], -1e6f, 1e6f))
            return 0;
    Vertex* vertices = frame->vertices + (frame->triangles - 1) * 3;
    const Material* mat = frame->scene.materials + (int)vertices[0].position.w;
    project_primitive(uvw, mat->maps, mat->surface.w);
    for (int i = 0; i < 3; ++i)
        vertices[i].coordinate = uvw[i];
    return 1;
}

int32_t tenon_rt_coordinates2(int64_t id, double ax, double ay, double az, double aw, double bx,
                              double by, double bz, double bw, double cx, double cy, double cz,
                              double cw) {
    Frame* frame = rt_frame(id);
    if (!frame || !frame->triangles || !frame->dirty)
        return 0;
    Vec4 uv[3] = {{ax, ay, az, aw}, {bx, by, bz, bw}, {cx, cy, cz, cw}};
    Vertex* vertices = frame->vertices + (frame->triangles - 1) * 3;
    for (int i = 0; i < 3; i++) {
        if (!vec_ok(uv[i], -1e6f, 1e6f) || !(fabsf(uv[i].w) <= 1e6f))
            return 0;
        vertices[i].coordinate = uv[i];
    }
    return 1;
}
