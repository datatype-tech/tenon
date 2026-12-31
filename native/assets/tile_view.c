#include "tiled.h"
#include "../rays.h"
#include "../mesh.h"
#include <math.h>

/** The full and portable players project primitive UVs from local distances
 * on the dominant face (render/projection.h). Clip before wrapping, so a
 * close view of the middle of a wall does not fetch both UV extremes. */
typedef struct {
    double axis[4][3], right2, up2, front, back, aperture, focus;
    bool ortho;
} View;
typedef struct {
    double x, y, z, u, v;
} Corner;

static double dot(const double* a, const double* b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

static bool lens(View* v, int64_t frame) {
    for (int i = 0; i < 4; ++i)
        for (int j = 0; j < 3; ++j)
            v->axis[i][j] = tenon_rays_camera(frame, 0, i * 4 + j);
    v->ortho = tenon_rays_camera(frame, 0, 3) > 0;
    v->right2 = dot(v->axis[1], v->axis[1]);
    v->up2 = dot(v->axis[2], v->axis[2]);
    v->aperture = tenon_rays_camera(frame, 0, 16);
    v->focus = tenon_rays_camera(frame, 0, 17);
    /** Perspective clip distances are measured along a unit ray. */
    v->front = v->ortho ? tenon_rays_camera(frame, 0, 18) : 0;
    v->back = tenon_rays_camera(frame, 0, 19);
    return v->right2 > 0 && v->up2 > 0 && v->back > v->front;
}

static double distance_to(const View* v, Corner p, int plane) {
    if (plane == 0)
        return p.z - v->front;
    if (plane == 1)
        return v->back - p.z;
    /** A small guard band covers motion and jitter at the screen boundary. */
    double r = v->ortho ? 1.04 : 1.04 * p.z;
    /** The thin-lens shift is bounded by aperture * |1 - z / focus|.
     * Use a linear envelope so every clipping plane stays convex. */
    if (v->aperture > 0 && v->focus > 0)
        r += v->aperture * (1 + p.z / v->focus) / sqrt(plane < 4 ? v->right2 : v->up2);
    double a = plane < 4 ? p.x : p.y;
    return (plane & 1) ? r - a : r + a;
}

static Corner mix(Corner a, Corner b, double t) {
    return (Corner){a.x + t * (b.x - a.x), a.y + t * (b.y - a.y), a.z + t * (b.z - a.z),
                    a.u + t * (b.u - a.u), a.v + t * (b.v - a.v)};
}

/** Each half-space adds at most one vertex to the convex polygon. */
static int clip(const View* v, int plane, int n, const Corner* src, Corner* dest) {
    int k = 0;
    Corner a = src[n - 1];
    double d = distance_to(v, a, plane);
    for (int i = 0; i < n; ++i) {
        Corner b = src[i];
        double e = distance_to(v, b, plane);
        if ((d < 0) != (e < 0))
            dest[k++] = mix(a, b, d / (d - e));
        if (e >= 0)
            dest[k++] = b;
        a = b;
        d = e;
    }
    return k;
}

static void repeat(double* a, double* b) {
    if (*b - *a >= 1) {
        *a = 0;
        *b = 1;
    } else {
        *a -= floor(*a);
        *b -= floor(*b);
    }
}

static bool project(const View* v, const double* m, const double* size, int side, TvtArea* area) {
    Corner points[2][12];
    int axis = side / 2;
    for (int i = 0; i < 4; ++i) {
        double p[3], w[3];
        p[axis] = side & 1 ? .5 : -.5;
        p[(axis + 1) % 3] = i == 1 || i == 2 ? .5 : -.5;
        p[(axis + 2) % 3] = i >= 2 ? .5 : -.5;
        for (int j = 0; j < 3; ++j)
            w[j] = dot(m + j * 4, p) + m[j * 4 + 3] - v->axis[0][j];
        points[0][i] = (Corner){dot(w, v->axis[1]) / v->right2, dot(w, v->axis[2]) / v->up2,
                                dot(w, v->axis[3]), axis == 0 ? p[2] * size[2] : p[0] * size[0],
                                axis == 1 ? p[2] * size[2] : -p[1] * size[1]};
    }
    int n = 4;
    for (int i = 0; i < 6 && n; ++i)
        n = clip(v, i, n, points[i % 2], points[1 - i % 2]);
    if (n < 3)
        return false;
    Corner p = points[0][0];
    *area = (TvtArea){p.u, p.v, p.u, p.v};
    for (int i = 1; i < n; ++i) {
        p = points[0][i];
        area->u0 = fmin(area->u0, p.u);
        area->v0 = fmin(area->v0, p.v);
        area->u1 = fmax(area->u1, p.u);
        area->v1 = fmax(area->v1, p.v);
    }
    repeat(&area->u0, &area->u1);
    repeat(&area->v0, &area->v1);
    return true;
}

int32_t tenon_texture_project(int64_t id, int64_t frame, int32_t material, int32_t pixels,
                              double scale, double ax, double ay, double az, double tx, double bx,
                              double by, double bz, double ty, double cx, double cy, double cz,
                              double tz) {
    Atlas* a = get_atlas(id);
    if (!a || !a->pool || (unsigned)material >= MAX_MATERIALS || (unsigned)pixels > 8192)
        return 0;
    if (!pixels)
        return 1;
    TvtImage* maps[MAP_COUNT];
    bool tiled = false;
    for (int i = 0; i < MAP_COUNT; ++i) {
        maps[i] = tvt_bound(a, (unsigned)material, (unsigned)i);
        if (!maps[i])
            continue;
        if (maps[i]->demand < (unsigned)pixels)
            maps[i]->demand = (unsigned)pixels;
        tiled |= maps[i]->tiles != NULL;
    }
    if (!tiled)
        return 1;
    tvt_observe(a, (unsigned)material, (unsigned)pixels);
    View v;
    if (!lens(&v, frame))
        return 0;
    const double m[] = {ax, ay, az, tx, bx, by, bz, ty, cx, cy, cz, tz};
    double size[3];
    for (int k = 0; k < 3; ++k) {
        double dir[] = {m[k], m[k + 4], m[k + 8]};
        size[k] = scale * sqrt(dot(dir, dir));
        if (!isfinite(size[k]) || !isfinite(m[4 * k + 3]))
            return 0;
    }
    /** Bound the narrowest texture footprint, including anisotropic
     * filtering. A level cannot contribute once a pixel spans two of its
     * texels even along the smaller axis. Shear widens the conservative
     * range. Coverage always samples the base level. */
    double height = tenon_mesh_budget(frame, 1);
    if (!(height > 0))
        return 0;
    double stretch = 1;
    for (int k = 0; k < 3; ++k) {
        int j = (k + 1) % 3;
        double d = m[k] * m[j] + m[k + 4] * m[j + 4] + m[k + 8] * m[j + 8];
        double norm = size[k] * size[j];
        if (norm > 0)
            stretch = fmax(stretch, 1 + fabs(d * scale * scale / norm));
    }
    double pixel = 2 * sqrt(v.up2 / stretch) * fabs(scale) / height;
    for (int i = 0; i < MAP_COUNT; ++i) {
        TvtImage* img = maps[i];
        if (!img || !img->tiles)
            continue;
        unsigned owner = tvt_owner(a, (unsigned)material, (unsigned)i);
        bool base = (a->maps[material][i].flags & MAP_ALPHA) || (a->maps[owner][i].flags & 16u);
        double span = pixel * fmin(img->h.width, img->h.height);
        for (unsigned l = 0; l < img->h.root; ++l, span *= .5) {
            View layer = v;
            if (!base && span > 0) {
                double limit = 2.1 / span;
                if (v.ortho && limit < 1)
                    continue;
                if (!v.ortho)
                    layer.back = fmin(v.back, limit);
                if (layer.back < layer.front)
                    continue;
            }
            for (int side = 0; side < 6; ++side) {
                TvtArea area;
                if (!project(&layer, m, size, side, &area))
                    continue;
                tvt_require(&img->tiles->window[l], area);
                /** Tiny boxes can show only a small patch of a much larger
                 * map. Its footprint, not the box diameter, sets the floor. */
                TvtMip next = img->mips[l + 1];
                unsigned edge = next.width > next.height ? next.width : next.height;
                if (img->demand <= edge)
                    img->demand = edge + 1;
            }
        }
    }
    return 1;
}
