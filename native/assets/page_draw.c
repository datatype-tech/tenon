#include "page_cache.h"
#include "../render.h"

#ifdef TENON_PORTABLE
#include "../../portable/src/resident.h"
#else
#include "../render/scene.h"
#endif

int32_t tenon_pages_plan(int64_t stream, int32_t slots) {
    TvStream* s = tv_stream(stream);
    if (!s || slots < 1 || slots > 16384)
        return 0;
    s->gpu_slots = slots;
    return 1;
}

typedef struct {
    double x, y, z;
} TvVec;
static TvVec apply(const double* m, const float* p) {
    return (TvVec){m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3],
                   m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7],
                   m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11]};
}
static TvVec normal(TvVec p, TvVec fallback) {
    double l = sqrt(p.x * p.x + p.y * p.y + p.z * p.z);
    if (!(l > 1e-14))
        return fallback;
    return (TvVec){p.x / l, p.y / l, p.z / l};
}
static TvVec cross(TvVec a, TvVec b, TvVec c) {
    TvVec u = {b.x - a.x, b.y - a.y, b.z - a.z};
    TvVec v = {c.x - a.x, c.y - a.y, c.z - a.z};
    return normal((TvVec){u.y * v.z - u.z * v.y, u.z * v.x - u.x * v.z, u.x * v.y - u.y * v.x},
                  (TvVec){0});
}

int32_t tenon_pages_matrix(int64_t id, int32_t slot, double a, double b, double c, double d,
                           double e, double f, double g, double h, double i, double j, double k,
                           double l) {
    TvStream* s = tv_stream(id);
    double m[] = {a, b, c, d, e, f, g, h, i, j, k, l};
    if (!s || (unsigned)slot >= 3)
        return 0;
    for (int x = 0; x < 12; x++)
        if (!isfinite(m[x]))
            return 0;
    memcpy(s->transform[slot], m, sizeof(m));
    s->matrices |= 1u << slot;
    return 1;
}

int32_t tenon_pages_draw(int64_t stream, int32_t index, int64_t frame, int32_t material,
                         int32_t object) {
    TvStream* s = tv_stream(stream);
    if (!s || (uint32_t)index >= s->header.count || s->matrices != 7)
        return 0;
    TvSlot* p = s->slots + index;
    if (!p->data || p->pin != s->epoch)
        return 0;
#ifdef TENON_PORTABLE
    int first = port_count();
#else
    Frame* target = rt_frame(frame);
    if (!target)
        return 0;
    uint32_t first = target->triangles;
#endif
    unsigned count = s->nodes[index].faces;
    for (unsigned i = 0; i < count; i++) {
        const uint32_t* f = p->faces + i * 3;
        const TvVertex *a = p->data + f[0], *b = p->data + f[1], *c = p->data + f[2];
        TvVec u = apply(s->transform[0], a->p), v = apply(s->transform[0], b->p),
              w = apply(s->transform[0], c->p);
        TvVec geom = cross(u, v, w);
        if (geom.x == 0 && geom.y == 0 && geom.z == 0)
            continue;
        TvVec x = normal(apply(s->transform[1], a->n), geom);
        TvVec y = normal(apply(s->transform[1], b->n), geom);
        TvVec z = normal(apply(s->transform[1], c->n), geom);
        TvVec r = apply(s->transform[2], a->p), q = apply(s->transform[2], b->p),
              t = apply(s->transform[2], c->p);
        int status = tenon_rt_triangle(frame, material, object, u.x, u.y, u.z, v.x, v.y, v.z, w.x,
                                       w.y, w.z, x.x, x.y, x.z, y.x, y.y, y.z, z.x, z.y, z.z, r.x,
                                       r.y, r.z, q.x, q.y, q.z, t.x, t.y, t.z);
        if (status == 2)
            continue;
        if (status != 1 ||
            tenon_rt_coordinates2(frame, a->uv[0], a->uv[1], a->uv[2], a->uv[3], b->uv[0], b->uv[1],
                                  b->uv[2], b->uv[3], c->uv[0], c->uv[1], c->uv[2], c->uv[3]) != 1)
            return 0;
    }
#ifdef TENON_PORTABLE
    uint32_t key = (uint32_t)stream * 1664525u + (uint32_t)index * 73856093u + (uint32_t)object;
    if (!port_record_pages(first, port_count() - first, s->gpu_slots, key))
        return 0;
#else
    target->paged_faces += target->triangles - first;
#endif
    return 1;
}
