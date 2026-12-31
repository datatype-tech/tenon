#include "../mesh.h"
#include "../render.h"
#include "clusters/indexed.hpp"

using namespace tenon;

extern "C" void mesh_destroy(IndexedMesh* mesh) {
    delete mesh;
}

static IndexedMesh* lookup(int64_t id) {
    Frame* frame = rt_frame(id);
    return frame ? frame->mesh : nullptr;
}

int64_t tenon_mesh_token(int64_t frame) {
    IndexedMesh* mesh = lookup(frame);
    return mesh ? mesh->token : 0;
}

int64_t tenon_mesh_allocate(int64_t id, int32_t vertices, int32_t faces) {
    Frame* f = rt_frame(id);
    if (!f || vertices < 1 || vertices > MAX_TRIANGLES * 3 || faces < 1 || faces > MAX_TRIANGLES)
        return 0;
    int64_t token = tenon_mesh_token(id);
    if (token == INT64_MAX)
        return 0;
    try {
        auto mesh = std::make_unique<IndexedMesh>();
        mesh->vertices = std::make_unique<ModelVertex[]>(vertices);
        mesh->faces = std::make_unique<Face[]>(faces);
        mesh->vertex_count = vertices;
        mesh->face_count = faces;
        mesh->token = token + 1;
        delete f->mesh;
        f->mesh = mesh.release();
        return f->mesh->token;
    } catch (...) {
        return 0;
    }
}

int32_t tenon_mesh_vertex(int64_t frame, int32_t index, double x, double y, double z, double nx,
                          double ny, double nz, double u, double v, double px, double py, double pz,
                          int32_t animated) {
    return tenon_mesh_vertex_uvs(frame, index, x, y, z, nx, ny, nz, u, v, 0, 0, px, py, pz,
                                 animated);
}
int32_t tenon_mesh_vertex_uvs(int64_t frame, int32_t index, double x, double y, double z, double nx,
                              double ny, double nz, double u, double v, double u1, double v1,
                              double px, double py, double pz, int32_t animated) {
    IndexedMesh* mesh = lookup(frame);
    if (!mesh || unsigned(index) >= mesh->vertex_count)
        return 0;
    auto& old = mesh->vertices[index];
    if (old.present && !old.animated)
        mesh->parts.clear();
    old = {
        {x, y, z}, {nx, ny, nz}, {px, py, pz}, u, v, u1, v1, true, animated != 0 || old.animated};
    return 1;
}

int32_t tenon_mesh_face(int64_t frame, int32_t index, int32_t a, int32_t b, int32_t c) {
    IndexedMesh* mesh = lookup(frame);
    if (!mesh || unsigned(index) >= mesh->face_count || unsigned(a) >= mesh->vertex_count ||
        unsigned(b) >= mesh->vertex_count || unsigned(c) >= mesh->vertex_count)
        return 0;
    if (mesh->faces[index].present)
        mesh->parts.clear();
    mesh->faces[index] = {unsigned(a), unsigned(b), unsigned(c), true};
    return 1;
}

int32_t tenon_mesh_matrix(int64_t frame, int32_t slot, double xx, double xy, double xz, double ox,
                          double yx, double yy, double yz, double oy, double zx, double zy,
                          double zz, double oz) {
    IndexedMesh* mesh = lookup(frame);
    if (!mesh || unsigned(slot) >= 3)
        return 0;
    mesh->matrices[slot] = {{{xx, xy, xz}, {yx, yy, yz}, {zx, zy, zz}}, {ox, oy, oz}};
    mesh->transforms |= 1u << slot;
    return 1;
}

static V normal(const Matrix& m, V n, V fallback) {
    return unit(m.apply(dot(n, n) < 1e-12 ? fallback : n));
}

int32_t tenon_mesh_submit(int64_t id, int32_t first, int32_t end, int32_t material,
                          int32_t object) {
    IndexedMesh* mesh = lookup(id);
    if (!mesh || first < 0 || first >= end || unsigned(end) > mesh->face_count ||
        mesh->transforms != 7)
        return 0;
    mesh->transforms = 0;
    const auto& w = mesh->matrices[0];
    const auto& n = mesh->matrices[1];
    const auto& prev = mesh->matrices[2];
    bool emitted = false;
    unsigned count = end - first;
#ifdef TENON_NATIVE_PREVIEW
    Frame* frame = rt_frame(id);
    const Face* faces;
    try {
        faces = tenon::select(frame, *mesh, first, count);
    } catch (...) {
        return 0;
    }
    if (!faces)
        return 0;
#else
    const Face* faces = mesh->faces.get() + first;
#endif
    for (unsigned i = 0; i < count; ++i) {
        const auto& face = faces[i];
        if (!face.present)
            return 0;
        const auto& a = mesh->vertices[face.a];
        const auto& b = mesh->vertices[face.b];
        const auto& c = mesh->vertices[face.c];
        if (!a.present || !b.present || !c.present)
            return 0;
        V ng = unit(cross(b.position - a.position, c.position - a.position));
        if (dot(ng, ng) < 0.5)
            continue;
        V x = w.apply(a.position), y = w.apply(b.position), z = w.apply(c.position);
        V na = normal(n, a.normal, ng), nb = normal(n, b.normal, ng), nc = normal(n, c.normal, ng);
        V pa = prev.apply(a.previous), pb = prev.apply(b.previous), pc = prev.apply(c.previous);
        /** Apply exactly the same float conversion, collapse and UV validation
         * as the scalar primitive path used for procedural shapes. */
        int status = tenon_rt_triangle(id, material, object, x.x, x.y, x.z, y.x, y.y, y.z, z.x, z.y,
                                       z.z, na.x, na.y, na.z, nb.x, nb.y, nb.z, nc.x, nc.y, nc.z,
                                       pa.x, pa.y, pa.z, pb.x, pb.y, pb.z, pc.x, pc.y, pc.z);
        if (status == 2)
            continue;
        if (status != 1 || !tenon_rt_coordinates2(id, a.u, a.v, a.u1, a.v1, b.u, b.v, b.u1, b.v1,
                                                  c.u, c.v, c.u1, c.v1))
            return 0;
        emitted = true;
    }
    return emitted;
}
