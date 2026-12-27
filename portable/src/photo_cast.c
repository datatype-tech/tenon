#include "photo_scene.h"
#include "render/cutout.h"

typedef struct {
    int x, y, z;
    V3 shear, inverse;
} Basis;

static float inverse(float v) {
    return fabsf(v) < 1e-30f ? copysignf(1e30f, v) : 1 / v;
}

static Basis basis(V3 d) {
    int z = fabsf(d.x) > fabsf(d.y) ? 0 : 1;
    if (fabsf(d.z) > fabsf(component(d, z)))
        z = 2;
    int x = (z + 1) % 3, y = (z + 2) % 3;
    float s = 1 / component(d, z);
    return (Basis){x, y, z, vec(component(d, x) * s, component(d, y) * s, s),
                   vec(inverse(d.x), inverse(d.y), inverse(d.z))};
}

static inline float entry(const PhotoNode* node, V3 start, V3 inv, float near_t, float far_t) {
    V3 x = multiply(sub(node->lo, start), inv), y = multiply(sub(node->hi, start), inv);
    float lo = near_t, hi = far_t;
    float a = x.x < y.x ? x.x : y.x, b = x.x < y.x ? y.x : x.x;
    lo = lo > a ? lo : a;
    hi = hi < b ? hi : b;
    if (lo > hi * 1.000001f)
        return -1;
    a = x.y < y.y ? x.y : y.y;
    b = x.y < y.y ? y.y : x.y;
    lo = lo > a ? lo : a;
    hi = hi < b ? hi : b;
    if (lo > hi * 1.000001f)
        return -1;
    a = x.z < y.z ? x.z : y.z;
    b = x.z < y.z ? y.z : x.z;
    lo = lo > a ? lo : a;
    hi = hi < b ? hi : b;
    return lo <= hi * 1.000001f ? lo : -1;
}

// Project along the dominant ray axis. Both faces sharing an edge use the
// same endpoint coordinates and opposite orientations of that edge.
static inline V3 shear(V3 point, Basis k) {
    float t = component(point, k.z);
    return vec(component(point, k.x) - k.shear.x * t, component(point, k.y) - k.shear.y * t,
               t * k.shear.z);
}
static inline float det(V3 a, V3 b) {
    return (float)((double)a.x * b.y - (double)a.y * b.x);
}
static inline float hit_alpha(const Paint* p, const Corner* a, const Corner* b, const Corner* c,
                              float u, float v) {
    if (!p->texture || !(p->texture->flags & MAP_ALPHA))
        return 1;
    float w = 1 - u - v;
    Vec4 uv = {w * a->u + u * b->u + v * c->u, w * a->v + u * b->v + v * c->v,
               w * a->u1 + u * b->u1 + v * c->u1, w * a->v1 + u * b->v1 + v * c->v1};
    if (p->texture->flags & MAP_BLEND)
        return opacity(view.texels, p->texture, p->mapping, uv);
    return covered(view.texels, p->texture, p->mapping, uv);
}

bool photo_cast(const PhotoMesh* mesh, PhotoRay ray, PhotoHit* hit) {
    if (!mesh->count || dot(ray.dir, ray.dir) < 1e-18f)
        return false;
    Basis k = basis(ray.dir);
    int stack[48], used = 1;
    float distances[48];
    stack[0] = 0;
    distances[0] = ray.near;
    bool found = false;
    while (used) {
        if (distances[--used] > ray.far * 1.000001f)
            continue;
        const PhotoNode* node = mesh->nodes + stack[used];
        if (!node->count) {
            const PhotoNode* child = mesh->nodes + node->first;
            float a = entry(child, ray.start, k.inverse, ray.near, ray.far);
            float b = entry(child + 1, ray.start, k.inverse, ray.near, ray.far);
            if (a >= 0 && b >= 0) {
                distances[used] = a < b ? b : a;
                stack[used++] = node->first + (a < b);
                distances[used] = a < b ? a : b;
                stack[used++] = node->first + (a >= b);
            } else if (a >= 0 || b >= 0) {
                distances[used] = b >= 0 ? b : a;
                stack[used++] = node->first + (b >= 0);
            }
            continue;
        }
        for (int i = 0; i < node->count; i++) {
            int id = mesh->ids[node->first + i];
            Face f = mesh->faces[id];
            const Point *a = mesh->points + f.a, *b = mesh->points + f.b, *c = mesh->points + f.c;
            if (ray.skip_water && (a->tag >> 24))
                continue;
            V3 x = shear(sub(a->data.position, ray.start), k);
            V3 y = shear(sub(b->data.position, ray.start), k);
            V3 z = shear(sub(c->data.position, ray.start), k);
            float w = det(y, z), u = det(z, x), v = det(x, y);
            if ((w < 0 || u < 0 || v < 0) && (w > 0 || u > 0 || v > 0))
                continue;
            const float sum = w + u + v;
            if (sum == 0)
                continue;
            const float t = (w * x.z + u * y.z + v * z.z) / sum;
            if (!(t >= ray.near && t < ray.far))
                continue;
            float alpha =
                hit_alpha(&view.paint[a->material], &a->data, &b->data, &c->data, u / sum, v / sum);
            if (!(alpha > ray.threshold))
                continue;
            if (!hit)
                return true;
            found = true;
            ray.far = t;
            *hit = (PhotoHit){t, u / sum, v / sum, id, alpha};
        }
    }
    return found;
}
