#include "geometry.h"
#include "retained.h"
#include "photo_scene.h"
#include "gpu.h"
#include "resident.h"
#include "render.h"
#include "render/projection.h"
_Static_assert(sizeof(Point) == VERTEX_SIZE && sizeof(Face) == 12, "packed vertex stream");
static Point* points;
static Face* triangles;
static int used, count, capacity, faces;
static int old_used, old_count;
static bool complete, reusable;

int port_vertex_count(void) {
    return used;
}
bool port_advance(int v, int n) {
    if (!reusable || v > old_used - used || n > old_count - count)
        return false;
    used += v;
    count += n;
    return true;
}

PhotoMesh port_photo_mesh(void) {
    return (PhotoMesh){points, triangles, count, NULL, NULL};
}

void port_begin_geometry(void) {
    port_begin_ranges();
    reusable = complete;
    complete = false;
    used = count = 0;
    port_reset_resident();
}
void port_free_geometry(void) {
    port_forget_world();
    free(points);
    free(triangles);
    complete = false;
    port_drop_ranges();
    port_free_models();
    port_free_pages();
    port_free_resident();
    points = NULL;
    triangles = NULL;
    capacity = faces = 0;
    port_begin_geometry();
}
int port_count(void) {
    return count;
}
void port_face(int a, int b, int c) {
    triangles[count++] = (Face){a, b, c};
}

bool port_reserve(int n) {
    if ((unsigned)n > MAX_TRIANGLES)
        return false;
    if (count + n > MAX_TRIANGLES)
        return false;
    if (used + n * 3 > capacity) {
        int size = low(MAX_TRIANGLES * 3, high(used + n * 3, high(4096, capacity * 2)));
        Point* list = realloc(points, size * sizeof(Point));
        if (!list)
            return false;
        points = list;
        capacity = size;
    }
    if (count + n > faces) {
        int size = low(MAX_TRIANGLES, high(count + n, high(4096, faces * 2)));
        Face* list = realloc(triangles, size * sizeof(Face));
        if (!list)
            return false;
        triangles = list;
        faces = size;
    }
    return true;
}

uint32_t port_surface_tag(int object) {
    uint32_t tag = (uint32_t)object & 0xffffffu;
    for (int i = 0; i < view.waters; ++i)
        if (view.water[i].object == object)
            return tag | ((i + 1u) << 24);
    return tag;
}
int port_emit(Corner v, int material, uint32_t tag) {
    Point* dest = points + used;
    dest->data = v;
    dest->material = material;
    dest->tag = tag;
    return used++;
}
int32_t tenon_rt_triangle(int64_t id, int32_t material, int32_t object, double ax, double ay,
                          double az, double bx, double by, double bz, double cx, double cy,
                          double cz, double anx, double any, double anz, double bnx, double bny,
                          double bnz, double cnx, double cny, double cnz, double pax, double pay,
                          double paz, double pbx, double pby, double pbz, double pcx, double pcy,
                          double pcz) {
    if (id != 1 || material < 0 || material >= view.materials || !port_reserve(1))
        return 0;
    uint32_t tag = port_surface_tag(object);
    triangles[count++] = (Face){used, used + 1, used + 2};
    const Pattern* pat = view.paint[material].pattern;
    bool wood = pat && pat->kind == 2;
    port_emit((Corner){vec(ax, ay, az), vec(anx, any, anz), ax, ay, wood ? az : 0, 0}, material,
              tag);
    port_emit((Corner){vec(bx, by, bz), vec(bnx, bny, bnz), bx, by, wood ? bz : 0, 0}, material,
              tag);
    port_emit((Corner){vec(cx, cy, cz), vec(cnx, cny, cnz), cx, cy, wood ? cz : 0, 0}, material,
              tag);
    return 1;
}
int32_t tenon_rt_coordinates2(int64_t id, double ax, double ay, double az, double aw, double bx,
                              double by, double bz, double bw, double cx, double cy, double cz,
                              double cw) {
    if (id != 1 || used < 3)
        return 0;
    const float uv[][4] = {{ax, ay, az, aw}, {bx, by, bz, bw}, {cx, cy, cz, cw}};
    for (int i = 0; i < 3; i++) {
        Corner* q = &points[used - 3 + i].data;
        q->u = uv[i][0];
        q->v = uv[i][1];
        q->u1 = uv[i][2];
        q->v1 = uv[i][3];
    }
    return 1;
}
double tenon_rt_chart(int64_t id, int32_t material) {
    if (id != 1 || material < 0 || material >= view.materials)
        return 0;
    const Paint* m = view.paint + material;
    return needs_chart(m->texture) ? m->scale : 0;
}

int32_t tenon_rt_coordinates(int64_t id, double ax, double ay, double az, double bx, double by,
                             double bz, double cx, double cy, double cz) {
    if (id != 1 || used < 3)
        return 0;
    const Paint* paint = &view.paint[points[used - 1].material];
    Vec4 uv[3] = {{ax, ay, az, 0}, {bx, by, bz, 0}, {cx, cy, cz, 0}};
    project_primitive(uv, paint->texture, paint->scale);
    /** Keep local Z only for unprojected wood. Ordinary primitives do not
     * supply a second UV channel. Imported vertices go through coordinates2. */
    if (!paint->pattern || paint->pattern->kind != 2)
        uv[0].z = uv[1].z = uv[2].z = 0;
    return tenon_rt_coordinates2(id, uv[0].x, uv[0].y, uv[0].z, 0, uv[1].x, uv[1].y, uv[1].z, 0,
                                 uv[2].x, uv[2].y, uv[2].z, 0);
}

int port_draw_geometry(void) {
    bool retained =
        reusable && count == old_count && used == old_used && port_reused_faces() == count;
    complete = port_resolve(points, used, triangles, count, retained) != 0;
    old_count = count;
    old_used = used;
    return complete;
}
