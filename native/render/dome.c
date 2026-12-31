#include "dome.h"
#include "irradiance.h"
#include "../rays.h"

enum { ONE = 1 << 24 };
static const double pi = 3.141592653589793;

void tenon_rays_dome_probes(int64_t id) {
    Frame* f = rt_frame(id);
    /** Even a scene with no sky or bake receives diffuse light from probes.
     * Tell the live kernel to suppress its fallback ambient term. */
    if (f)
        f->scene.options |= 8u;
}

double tenon_rays_dome(int64_t id, int32_t field) {
    Frame* f = rt_frame(id);
    if (!f || (unsigned)field > 4)
        return NAN;
    if (field == 4)
        return f->scene.baked.layout.width;
    const Vec4 q = f->dome_value;
    return field == 0 ? f->scene.dome.image.width : (field == 1 ? q.x : field == 2 ? q.y : q.z);
}

double tenon_rays_irradiance(int64_t id, double x, double y, double z, double nx, double ny,
                             double nz) {
    Frame* f = rt_frame(id);
    if (!f || !isfinite(x + y + z + nx + ny + nz))
        return NAN;
    f->dome_value =
        probe_light(&f->scene.baked, f->texels, (Vec4){x, y, z, 0}, (Vec4){nx, ny, nz, 0});
    return f->dome_value.w;
}

/** Each worker has a private frame view for this result and its Embree hit. */
double tenon_rays_dome_color(int64_t id, double x, double y, double z, double roughness) {
    Frame* f = rt_frame(id);
    if (!f || !f->scene.dome.image.width || !(roughness >= -1 && roughness <= 1) || !isfinite(x) ||
        !isfinite(y) || !isfinite(z))
        return NAN;
    Vec4 dir = {x, y, z, 0};
    const Dome* d = &f->scene.dome;
    f->dome_value =
        roughness < 0 ? dome_diffuse(d, dir) : dome_radiance(d, f->texels, dir, roughness);
    return f->dome_value.x;
}

static int sample(const uint32_t* cdf, int n, double u, double* residual) {
    uint32_t value = (uint32_t)(u * ONE);
    int low = 0, high = n - 1;
    while (low < high) {
        int i = (low + high) / 2;
        if (cdf[i] > value)
            high = i;
        else
            low = i + 1;
    }
    uint32_t prev = low ? cdf[low - 1] : 0;
    *residual = (value + 0.5 - prev) / (cdf[low] - prev);
    return low;
}

static double mass(const uint32_t* cdf, int i) {
    return (cdf[i] - (i ? cdf[i - 1] : 0)) / (double)ONE;
}

/** u,v >= 0 selects a direction by inverting the discrete CDFs. The position
 * inside the selected intervals is uniform, so no extra random pair is needed.
 * u < 0 queries the same solid-angle density for a cosine-sampled direction. */
double tenon_rays_dome_pdf(int64_t id, double x, double y, double z, double u, double v) {
    Frame* f = rt_frame(id);
    if (!f || !f->scene.dome.image.flags || !isfinite(u) || !isfinite(v) ||
        !(u < 0 || (u < 1 && v >= 0 && v < 1)))
        return 0;
    const Dome* d = &f->scene.dome;
    const int w = d->image.width, h = d->image.height;
    const uint32_t* rows = f->texels + d->image.flags;
    int i, j;
    double r;
    if (u >= 0) {
        double a, b;
        j = sample(rows, h, v, &b);
        i = sample(rows + h + j * w, w, u, &a);
        double theta = pi * (j + b) / h;
        double phi = 2 * pi * ((i + a) / w - 0.5);
        r = sin(theta);
        double dx = sin(phi) * r, dz = -cos(phi) * r;
        Vec4 c = d->control;
        f->dome_value = (Vec4){c.x * dx - c.y * dz, cos(theta), c.x * dz + c.y * dx, 0};
    } else {
        Vec4 uv = dome_uv(d, (Vec4){x, y, z, 0});
        if (!isfinite(uv.x) || !isfinite(uv.y))
            return 0;
        i = (int)fmin(uv.x * w, w - 1);
        j = (int)fmin(uv.y * h, h - 1);
        r = sin(pi * uv.y);
    }
    return mass(rows, j) * mass(rows + h + j * w, i) * w * h / (2 * pi * pi * fmax(1e-7, r));
}
