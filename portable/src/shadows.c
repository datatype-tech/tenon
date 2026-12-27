#include "span.h"
#include "render/cutout.h"

enum { RESOLUTION = 512 };
static float depth[RESOLUTION * RESOLUTION];
static V3 right, up, center;
static float texel;
static bool enabled;

void port_shadow_begin(void) {
    enabled = view.lights > 0 && view.light[0].kind == 0 && view.overcast < 0.94f &&
              dot(view.light[0].energy, view.light[0].energy) > 0;
    if (!enabled)
        return;
    memset(depth, 0, sizeof(depth));
    V3 axis = fabsf(view.sun.y) < 0.98f ? vec(0, 1, 0) : vec(0, 0, 1);
    center = view.target;
    float half =
        clampf(0.81f * sqrtf(dot(sub(view.eye, center), sub(view.eye, center))), 6.0f, 40.0f);
    texel = 2 * half / RESOLUTION;
    right = scale(unit(cross(view.sun, axis)), 1 / texel);
    up = cross(view.sun, right);
    // Snap projection to texels to reduce shimmer during camera travel.
    float x = dot(center, right), y = dot(center, up);
    center = add(center,
                 scale(add(scale(right, roundf(x) - x), scale(up, roundf(y) - y)), texel * texel));
}
V3 port_shadow_point(V3 p) {
    if (!enabled)
        return vec(0, 0, 0);
    p = sub(p, center);
    return vec(RESOLUTION * 0.5f + dot(p, right), RESOLUTION * 0.5f + dot(p, up),
               120 + dot(p, view.sun));
}
void port_shadow_triangle(const Corner* p, const Corner* q, const Corner* r, const Paint* paint) {
    if (!enabled)
        return;
    V3 a = port_shadow_point(p->position), b = port_shadow_point(q->position),
       c = port_shadow_point(r->position);
    bool masked = paint->texture && (paint->texture->flags & MAP_ALPHA);
    int x0 = (int)clampf(ceilf(fminf(a.x, fminf(b.x, c.x))), 0, RESOLUTION);
    int x1 = (int)clampf(floorf(fmaxf(a.x, fmaxf(b.x, c.x))), -1, RESOLUTION - 1);
    int y0 = (int)clampf(ceilf(fminf(a.y, fminf(b.y, c.y))), 0, RESOLUTION);
    int y1 = (int)clampf(floorf(fmaxf(a.y, fmaxf(b.y, c.y))), -1, RESOLUTION - 1);
    if (x1 < x0 || y1 < y0)
        return;
    V3 ab = sub(b, a), ac = sub(c, a);
    float area = ab.x * ac.y - ac.x * ab.y;
    if (fabsf(area) < 1e-4f)
        return;
    float du = ac.y / area, dv = -ab.y / area;
    Slopes s = slopes(du, dv);
    for (int y = y0; y <= y1; y++) {
        float u = (x0 - a.x) * du - (y - a.y) * ac.x / area;
        float v = (x0 - a.x) * dv + (y - a.y) * ab.x / area;
        int left = x0, right = x1;
        if (x1 - x0 > 12) {
            if (!span(s, u, v, x0, x1, &left, &right))
                continue;
            u += (left - x0) * du;
            v += (left - x0) * dv;
        }
        for (int x = left; x <= right; x++, u += du, v += dv) {
            if (x1 - x0 <= 12 && (u < 0 || v < 0 || u + v > 1))
                continue;
            int i = y * RESOLUTION + x;
            float z = a.z + ab.z * u + ac.z * v;
            if (depth[i] >= z)
                continue;
            if (masked) {
                float w = 1 - u - v;
                Vec4 coord = {w * p->u + u * q->u + v * r->u, w * p->v + u * q->v + v * r->v,
                              w * p->u1 + u * q->u1 + v * r->u1, w * p->v1 + u * q->v1 + v * r->v1};
                if (paint->texture->flags & MAP_BLEND) {
                    static const unsigned char bayer[16] = {0, 8,  2, 10, 12, 4, 14, 6,
                                                            3, 11, 1, 9,  15, 7, 13, 5};
                    float threshold = (bayer[(x & 3) + 4 * (y & 3)] + .5f) / 16;
                    if (opacity(view.texels, paint->texture, paint->mapping, coord) < threshold)
                        continue;
                } else if (!covered(view.texels, paint->texture, paint->mapping, coord))
                    continue;
            }
            depth[i] = z;
        }
    }
}
// Receiver-plane depth in units of distance per shadow texel. Use the
// geometric face, not a perturbed shading normal. Nearly parallel faces
// have no well-defined footprint, so bound extrapolation at grazing angles.
V3 port_shadow_slope(V3 a, V3 b, V3 c) {
    if (!enabled)
        return vec(0, 0, 0);
    V3 normal = cross(sub(b, a), sub(c, a));
    if (fabsf(normal.z) < 1e-8f)
        return vec(0, 0, 0);
    float limit = 42 * texel;
    return vec(clampf(-normal.x / normal.z, -limit, limit),
               clampf(-normal.y / normal.z, -limit, limit), 0);
}

// Match the continuous 3x3 filter in world.frag. Here integer coordinates
// denote sample centers and larger depth is closer to the sun.
static V3 spline(float u) {
    return vec(.5f * (.5f - u) * (.5f - u), .75f - u * u, .5f * (.5f + u) * (.5f + u));
}
float port_shade(V3 p, V3 slope) {
    if (!enabled || p.x < 1 || p.x >= RESOLUTION - 1.5f || p.y < 1 || p.y >= RESOLUTION - 1.5f)
        return 1;
    int x = (int)(p.x + .5f), y = (int)(p.y + .5f);
    float u = p.x - x, v = p.y - y;
    V3 wx = spline(u), wy = spline(v);
    float z = p.z - u * slope.x - v * slope.y + texel * .32f;
    float values[3];
    for (int j = -1; j <= 1; ++j) {
        const float* d = depth + (y + j) * RESOLUTION + x;
        float q = z + slope.y * j;
        values[j + 1] =
            wx.x * (d[-1] > q - slope.x) + wx.y * (d[0] > q) + wx.z * (d[1] > q + slope.x);
    }
    V3 rows = vec(values[0], values[1], values[2]);
    return 1 - dot(wy, rows) * .42f * (1 - view.overcast);
}
