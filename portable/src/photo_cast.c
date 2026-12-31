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

#if defined(__SSE2__)
#include <xmmintrin.h>

/** Test both adjacent children in parallel. Transpose their four endpoints
 * to X, Y and Z lanes. No integer tags are interpreted as coordinates. */
static inline void intervals(const PhotoNode* pair, PhotoRay ray, V3 inv, float* a, float* b) {
    __m128 x, y, z, unused;
    _Static_assert(sizeof(PhotoNode) == sizeof(__m128) * 2, "packed BVH nodes");
    memcpy(&x, pair, 16);
    memcpy(&y, (const char*)pair + 16, 16);
    memcpy(&z, pair + 1, 16);
    memcpy(&unused, (const char*)(pair + 1) + 16, 16);
    _MM_TRANSPOSE4_PS(x, y, z, unused);
    x = _mm_mul_ps(_mm_sub_ps(x, _mm_set1_ps(ray.start.x)), _mm_set1_ps(inv.x));
    y = _mm_mul_ps(_mm_sub_ps(y, _mm_set1_ps(ray.start.y)), _mm_set1_ps(inv.y));
    z = _mm_mul_ps(_mm_sub_ps(z, _mm_set1_ps(ray.start.z)), _mm_set1_ps(inv.z));
    __m128 xx = _mm_shuffle_ps(x, x, 0xb1);
    __m128 yy = _mm_shuffle_ps(y, y, 0xb1);
    __m128 zz = _mm_shuffle_ps(z, z, 0xb1);
    __m128 lo = _mm_max_ps(_mm_max_ps(_mm_min_ps(x, xx), _mm_min_ps(y, yy)),
                           _mm_max_ps(_mm_min_ps(z, zz), _mm_set1_ps(ray.near)));
    __m128 hi = _mm_min_ps(_mm_min_ps(_mm_max_ps(x, xx), _mm_max_ps(y, yy)),
                           _mm_min_ps(_mm_max_ps(z, zz), _mm_set1_ps(ray.far)));
    __m128 valid = _mm_cmple_ps(lo, _mm_mul_ps(hi, _mm_set1_ps(1.000001f)));
    __m128 distance = _mm_or_ps(_mm_and_ps(valid, lo), _mm_andnot_ps(valid, _mm_set1_ps(-1)));
    *a = _mm_cvtss_f32(distance);
    *b = _mm_cvtss_f32(_mm_movehl_ps(distance, distance));
}
#elif defined(__ARM_NEON)
#include <arm_neon.h>
static inline void intervals(const PhotoNode* pair, PhotoRay ray, V3 inv, float* a, float* b) {
    float data[16];
    _Static_assert(sizeof(data) == sizeof(PhotoNode) * 2, "packed BVH nodes");
    memcpy(data, pair, sizeof(data));
    float32x4x4_t v = vld4q_f32(data);
    float32x4_t x = vmulq_n_f32(vsubq_f32(v.val[0], vdupq_n_f32(ray.start.x)), inv.x);
    float32x4_t y = vmulq_n_f32(vsubq_f32(v.val[1], vdupq_n_f32(ray.start.y)), inv.y);
    float32x4_t z = vmulq_n_f32(vsubq_f32(v.val[2], vdupq_n_f32(ray.start.z)), inv.z);
    float32x4_t lo =
        vmaxq_f32(vmaxq_f32(vminq_f32(x, vrev64q_f32(x)), vminq_f32(y, vrev64q_f32(y))),
                  vmaxq_f32(vminq_f32(z, vrev64q_f32(z)), vdupq_n_f32(ray.near)));
    float32x4_t hi =
        vminq_f32(vminq_f32(vmaxq_f32(x, vrev64q_f32(x)), vmaxq_f32(y, vrev64q_f32(y))),
                  vminq_f32(vmaxq_f32(z, vrev64q_f32(z)), vdupq_n_f32(ray.far)));
    uint32x4_t valid = vcleq_f32(lo, vmulq_n_f32(hi, 1.000001f));
    float32x4_t result = vbslq_f32(valid, lo, vdupq_n_f32(-1));
    *a = vgetq_lane_f32(result, 0);
    *b = vgetq_lane_f32(result, 2);
}
#elif defined(__wasm_simd128__)
#include "photo_packet.h"
#else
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

static inline void intervals(const PhotoNode* pair, PhotoRay r, V3 inv, float* a, float* b) {
    *a = entry(pair, r.start, inv, r.near, r.far);
    *b = entry(pair + 1, r.start, inv, r.near, r.far);
}
#endif

/** Project along the dominant ray axis. Both faces sharing an edge use the
 * same endpoint coordinates and opposite orientations of that edge. */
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
    int stack[48], used = 0;
    float distances[48];
    bool found = false;
    const PhotoNode* node = mesh->nodes;
    for (;;) {
        /** Follow the closest child in registers. Only save siblings, along
         * with the entry distance for pruning after an earlier closest hit. */
        while (!node->count) {
            const PhotoNode* child = mesh->nodes + node->first;
            float a, b;
            intervals(child, ray, k.inverse, &a, &b);
            if (a < 0 && b < 0)
                break;
            if (a >= 0 && b >= 0) {
                distances[used] = a < b ? b : a;
                stack[used++] = node->first + (a < b);
            }
            node = child + (a < 0 || (b >= 0 && b <= a));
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
        do {
            if (!used)
                return found;
        } while (distances[--used] > ray.far * 1.000001f);
        node = mesh->nodes + stack[used];
    }
}
