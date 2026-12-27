#include "span.h"

#include "material.h"
#include "optics.h"
static void project(Varying* p) {
    float q = view.ortho ? 1 : 1 / p->z;
    p->x = (screen.width - 1) * 0.5f + p->x * q;
    p->y = (screen.height - 1) * 0.5f + p->y * q;
    if (!view.ortho)
        p->z = q;
}

// A shared edge belongs to exactly one translucent triangle. Evaluate
// the edge in double precision with a common origin at the sample center.
static bool owns_edge(Varying a, Varying b, int x, int y, bool positive) {
    double e = ((double)a.x - x) * ((double)b.y - y) - ((double)b.x - x) * ((double)a.y - y);
    if (e != 0)
        return (e > 0) == positive;
    return (a.y == b.y ? a.x < b.x : a.y < b.y) == positive;
}

// Edge equations advance by one pixel. Only surviving fragments require
// perspective-correct UV, color and light-space interpolation.
static void raster(Varying a, Varying b, Varying c, const Paint* paint, int water, int top,
                   int bottom) {
    project(&a);
    project(&b);
    project(&c);
    int w = screen.width, h = screen.height;
    int x0 = (int)clampf(ceilf(fminf(a.x, fminf(b.x, c.x))), 0, w);
    int x1 = (int)clampf(floorf(fmaxf(a.x, fmaxf(b.x, c.x))), -1, w - 1);
    int y0 = (int)clampf(ceilf(fminf(a.y, fminf(b.y, c.y))), 0, h);
    int y1 = (int)clampf(floorf(fmaxf(a.y, fmaxf(b.y, c.y))), -1, h - 1);
    y0 = high(y0, top);
    y1 = low(y1, bottom - 1);
    if (x1 < x0 || y1 < y0)
        return;
    float dx = b.x - a.x, dy = b.y - a.y, ex = c.x - a.x, ey = c.y - a.y;
    float area = dx * ey - dy * ex;
    if (fabsf(area) < 0.00001f)
        return;
    bool translucent = !water && paint->texture && (paint->texture->flags & MAP_BLEND);
    MaterialFace face = {0};
    if (!water && paint->texture)
        face = face_basis(paint, &a, &b, &c, area);
    float du = ey / area, dv = -dy / area;
    Slopes s = slopes(du, dv);
    V3 slope = port_shadow_slope(a.shadow, b.shadow, c.shadow);
    float dzb = b.z - a.z, dzc = c.z - a.z;
    for (int y = y0; y <= y1; ++y) {
        float u = (x0 - a.x) * du - (y - a.y) * ex / area;
        float v = (x0 - a.x) * dv + (y - a.y) * dx / area;
        int left = x0, right = x1;
        if (x1 - x0 > 12) {
            if (!span(s, u, v, x0, x1, &left, &right))
                continue;
            u += (left - x0) * du;
            v += (left - x0) * dv;
        }
        for (int x = left; x <= right; ++x, u += du, v += dv) {
            if (x1 - x0 <= 12 && (u < -0.000015f || v < -0.000015f || u + v > 1.000015f))
                continue;
            int index = y * w + x;
            float i = 1 - u - v, j = u, k = v;
            float depth = a.z + dzb * u + dzc * v;
            if (view.ortho)
                depth = 1 / (1 + depth);
            if (screen.depth[index] >= depth)
                continue;
            if (translucent &&
                (!owns_edge(a, b, x, y, area > 0) || !owns_edge(b, c, x, y, area > 0) ||
                 !owns_edge(c, a, x, y, area > 0)))
                continue;
            if (!view.ortho) {
                float factor = 1 / depth;
                i *= a.z * factor;
                j *= b.z * factor;
                k *= c.z * factor;
            }
            float alpha = 1;
            V3 rgb = combine(a.rgb, b.rgb, c.rgb, i, j, k);
            V3 light = combine(a.shadow, b.shadow, c.shadow, i, j, k);
            float visible = port_shade(light, slope);
            if (!water && paint->texture) {
                if (!mapped_pixel(paint, &face, &a, &b, &c, i, j, k, &rgb, &alpha, visible))
                    continue;
            } else if (!water && pixel_lighting()) {
                V3 p = combine(a.position, b.position, c.position, i, j, k);
                V3 eye = view.ortho ? scale(view.forward, -1) : unit(sub(view.eye, p));
                rgb = port_lit(paint, p, unit(rgb), eye, 1, visible);
                if (view.fog > 0) {
                    float z = dot(sub(p, view.eye), view.forward);
                    rgb = mix(rgb, view.horizon, 1 - expf(-view.fog * fmaxf(0, z - 2.6f)));
                }
            }
            if (!translucent)
                screen.depth[index] = depth;
            float shadow = !water && pixel_lighting() ? 1 : 1 - .42f * (1 - visible);
            if (water && view.optics) {
                V3 p = combine(a.position, b.position, c.position, i, j, k);
                screen.pixels[index] = color(port_optics(p, unit(rgb), water, index, shadow));
            } else {
                uint32_t src = color(scale(rgb, shadow));
                if (translucent)
                    src = blend(screen.pixels[index], src, (unsigned)(alpha * 255 + .5f));
                screen.pixels[index] = src;
            }
        }
    }
}
static Varying crossing(Varying a, Varying b) {
    float t = (port_near - a.z) / (b.z - a.z);
    return (Varying){
        a.x + t * (b.x - a.x),   a.y + t * (b.y - a.y),      port_near,
        mix(a.rgb, b.rgb, t),    mix(a.shadow, b.shadow, t), mix(a.position, b.position, t),
        a.u + t * (b.u - a.u),   a.v + t * (b.v - a.v),      a.u1 + t * (b.u1 - a.u1),
        a.v1 + t * (b.v1 - a.v1)};
}
void port_triangle(Varying a, Varying b, Varying c, int material, int water, int top, int bottom) {
    const Paint* paint = &view.paint[material];
    if (a.z >= port_near && b.z >= port_near && c.z >= port_near) {
        raster(a, b, c, paint, water, top, bottom);
        return;
    }
    if (a.z < port_near && b.z < port_near && c.z < port_near)
        return;
    Varying input[] = {a, b, c}, poly[4];
    int n = 0;
    for (int i = 0; i < 3; ++i) {
        Varying p = input[i], q = input[(i + 1) % 3];
        if (p.z >= port_near)
            poly[n++] = p;
        if ((p.z >= port_near) != (q.z >= port_near))
            poly[n++] = crossing(p, q);
    }
    for (int i = 2; i < n; ++i)
        raster(poly[0], poly[i - 1], poly[i], paint, water, top, bottom);
}
