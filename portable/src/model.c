#include "geometry.h"
#include "mesh.h"
#include "retained.h"

/** Topology persists across frames. Each instance transforms a shared vertex
 * only once per draw, even when a deformed mesh is bound multiple times. */
typedef struct {
    Corner local;
    unsigned epoch;
    int vertex;
    bool set;
} Source;

static Source* sources;
static Face* indices;
static float transforms[2][12];
static int vertex_count, face_count;
static unsigned serial;
static int64_t token;
static uint64_t revision;
static int selected, current_material;
static uint32_t current_tag;

void port_free_models(void) {
    free(sources);
    free(indices);
    sources = NULL;
    indices = NULL;
    vertex_count = face_count = selected = 0;
}
int32_t tenon_mesh_accelerated(void) {
    return 2;
}
int64_t tenon_mesh_token(int64_t frame) {
    return frame == 1 && sources ? token : 0;
}
int64_t tenon_mesh_allocate(int64_t frame, int32_t vertices, int32_t n) {
    if (frame != 1 || vertices <= 0 || vertices > MAX_TRIANGLES * 3 || n <= 0 || n > MAX_TRIANGLES)
        return 0;
    Source* v = calloc(vertices, sizeof(Source));
    Face* f = malloc(n * sizeof(Face));
    if (!v || !f) {
        free(v);
        free(f);
        return 0;
    }
    memset(f, 0xff, n * sizeof(Face));
    free(sources);
    free(indices);
    sources = v;
    indices = f;
    vertex_count = vertices;
    face_count = n;
    ++revision;
    return ++token;
}
int32_t tenon_mesh_vertex_uvs(int64_t frame, int32_t i, double x, double y, double z, double nx,
                              double ny, double nz, double u, double v, double u1, double v1,
                              double px, double py, double pz, int32_t animated) {
    if (frame != 1 || (unsigned)i >= (unsigned)vertex_count)
        return 0;
    Corner local = {vec(x, y, z), vec(nx, ny, nz), u, v, u1, v1};
    if (sources[i].set && !memcmp(&sources[i].local, &local, sizeof(local)))
        return 1;
    ++revision;
    sources[i] = (Source){.local = local, .set = true};
    return 1;
}
int32_t tenon_mesh_face(int64_t frame, int32_t i, int32_t a, int32_t b, int32_t c) {
    if (frame != 1 || (unsigned)i >= (unsigned)face_count || a < 0 || b < 0 || c < 0 ||
        high(a, high(b, c)) >= vertex_count || !sources[a].set || !sources[b].set ||
        !sources[c].set)
        return 0;
    ++revision;
    indices[i] = (Face){a, b, c};
    return 1;
}
int32_t tenon_mesh_matrix(int64_t frame, int32_t slot, double xx, double xy, double xz, double ox,
                          double yx, double yy, double yz, double oy, double zx, double zy,
                          double zz, double oz) {
    if (frame != 1 || (unsigned)slot > 2)
        return 0;
    float t[] = {xx, xy, xz, ox, yx, yy, yz, oy, zx, zy, zz, oz};
    if (slot < 2)
        memcpy(transforms[slot], t, sizeof(t));
    return 1;
}
static V3 apply(const float* m, V3 a) {
    return vec(m[0] * a.x + m[1] * a.y + m[2] * a.z + m[3],
               m[4] * a.x + m[5] * a.y + m[6] * a.z + m[7],
               m[8] * a.x + m[9] * a.y + m[10] * a.z + m[11]);
}
Corner port_transform(Corner v) {
    v.position = apply(transforms[0], v.position);
    v.normal = unit(apply(transforms[1], v.normal));
    return v;
}

static int transform(int i) {
    Source* src = sources + i;
    if (src->epoch != serial) {
        src->vertex = port_emit(port_transform(src->local), current_material, current_tag);
        src->epoch = serial;
    }
    return src->vertex;
}

static bool prepare(int material, int object, int total) {
    if (material < 0 || material >= view.materials || total <= 0 || !port_reserve(total))
        return false;
    if (++serial == 0) {
        for (int i = 0; i < vertex_count; ++i)
            sources[i].epoch = 0;
        ++serial;
    }
    current_material = material;
    current_tag = port_surface_tag(object);
    selected = 0;
    return true;
}
static void triangle(int a, int b, int c) {
    int x = transform(a), y = transform(b), z = transform(c);
    port_face(x, y, z);
}

int32_t tenon_mesh_submit(int64_t frame, int32_t start, int32_t end, int32_t material,
                          int32_t object) {
    if (frame != 1 || start < 0 || start >= end || end > face_count ||
        !prepare(material, object, end - start))
        return 0;
    if (port_model_range(material, current_tag, start, end, revision, transforms))
        return 1;
    for (int i = start; i < end; i++) {
        Face f = indices[i];
        if (f.a < 0)
            return 0;
        triangle(f.a, f.b, f.c);
    }
    return tenon_port_remember();
}

/** A selected cluster reuses the vertex and transform caches, without
 * overwriting the high-detail model's original index buffer. */
int32_t tenon_port_subset(int32_t material, int32_t object, int32_t total) {
    if (total > face_count || !prepare(material, object, total))
        return 0;
    selected = total;
    return 1;
}
int32_t tenon_port_element(int32_t a, int32_t b, int32_t c) {
    if (!selected || a < 0 || b < 0 || c < 0 || high(a, high(b, c)) >= vertex_count ||
        !sources[a].set || !sources[b].set || !sources[c].set)
        return 0;
    --selected;
    triangle(a, b, c);
    return 1;
}
