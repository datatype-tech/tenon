#ifndef TENON_PLAYER_MATERIAL_H
#define TENON_PLAYER_MATERIAL_H
#include "draw.h"
#include "render/sampler.h"

static V3 combine(V3 a, V3 b, V3 c, float i, float j, float k) {
    return add(add(scale(a, i), scale(b, j)), scale(c, k));
}
typedef struct {
    MapCone cone;
    V3 tangent, plane;
    float sign, primary, secondary;
} MaterialFace;
static Vec4 varying_uv(const Varying* v) {
    return (Vec4){v->u, v->v, v->u1, v->v1};
}
static float map_span(float x, float y, float u, float v, float area) {
    return sqrtf(fabsf((x * v - y * u) / area));
}
static MaterialFace face_basis(const Paint* paint, const Varying* a, const Varying* b,
                               const Varying* c, float area) {
    MaterialFace result = {0};
    result.primary = map_span(b->u - a->u, b->v - a->v, c->u - a->u, c->v - a->v, area);
    result.secondary = map_span(b->u1 - a->u1, b->v1 - a->v1, c->u1 - a->u1, c->v1 - a->v1, area);
    const Texture* t = paint->texture + 3;
    if (t->width) {
        const Mapping* op = paint->mapping + 3;
        float x, y, u, v, r, s;
        map_coord(t, op, varying_uv(a), &x, &y);
        map_coord(t, op, varying_uv(b), &u, &v);
        map_coord(t, op, varying_uv(c), &r, &s);
        float det = (u - x) * (s - y) - (r - x) * (v - y);
        if (fabsf(det) < 1e-12f)
            return result;
        result.sign = det < 0 ? -1 : 1;
        V3 ab = sub(b->position, a->position), ac = sub(c->position, a->position);
        result.tangent = unit(scale(sub(scale(ab, s - y), scale(ac, v - y)), result.sign));
        result.plane = cross(ab, ac);
    }
    return result;
}
static Vec4 fetch(const Paint* m, const MaterialFace* face, int slot, Vec4 coord) {
    return map_sample(view.texels, m->texture, m->mapping, slot, coord, face->primary,
                      face->secondary, &face->cone, view.feedback);
}
static V3 modulate(V3 value, Vec4 amount) {
    return vec(value.x * amount.x, value.y * amount.y, value.z * amount.z);
}
static inline float sample_material(Paint* target, const MaterialFace* face, Vec4 uv, V3* normal) {
    const Paint* source = target;
    const Texture* maps = source->texture;
    Paint paint = *source;
    V3 n = unit(*normal);
    if (maps[0].width)
        paint.base = modulate(paint.base, fetch(source, face, 0, uv));
    if (maps[1].width) {
        Vec4 mr = fetch(source, face, 1, uv);
        paint.rough *= mr.y;
        paint.metal *= mr.z;
    }
    if (maps[2].width)
        paint.emission = modulate(paint.emission, fetch(source, face, 2, uv));
    if (face->sign != 0) {
        V3 x = unit(sub(face->tangent, scale(n, dot(n, face->tangent))));
        V3 y = scale(cross(n, x), dot(face->plane, n) < 0 ? -face->sign : face->sign);
        Vec4 q = fetch(source, face, 3, uv);
        V3 d = add(scale(x, 2 * q.x - 1), scale(y, 2 * q.y - 1));
        V3 tilted = unit(add(scale(d, map_amount(maps[3])), scale(n, 2 * q.z - 1)));
        if (dot(n, tilted) > 0) {
            const Texture t = maps[3];
            const float span = t.flags & MAP_UV1 ? face->secondary : face->primary;
            const Vec4 op = source->mapping[3].uv;
            float scale2 = t.flags & MAP_TRANSFORM ? fabsf(op.z * op.w) : 1;
            paint.rough = map_roughness(paint.rough, t, span * span * scale2, 2 * q.x - 1,
                                        2 * q.y - 1, 2 * q.z - 1);
            n = tilted;
        }
    }
    float ao = 1;
    if (maps[4].width)
        ao -= map_amount(maps[4]) * (1 - fetch(source, face, 4, uv).x);
    *normal = n;
    *target = paint;
    return ao;
}
#endif
