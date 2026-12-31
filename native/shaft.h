#ifndef TENON_SHAFT_H
#define TENON_SHAFT_H
#include <math.h>

/** b = dot(eye - source, ray), q = |eye - source|^2. h and v are
 * dot(eye - source, axis) and dot(ray, axis). Clip the view segment to
 * a spherical light range and, for a spot, the forward half of its cone. */
typedef struct {
    double first, step, radius;
} Shaft;

static inline int tenon_beam_clip(Shaft* s, double b, double q, double h, double v, double range2,
                                  double outer, double spread, double lo, double hi, int samples) {
    const double closest = fmax(0.0, q - b * b);
    const double disc = range2 - closest;
    if (disc <= 0)
        return 0;
    const double chord = sqrt(disc);
    lo = fmax(lo, -b - chord);
    hi = fmin(hi, -b + chord);
    if (lo >= hi)
        return 0;
    if (outer > 0) {
        if (v > 0)
            lo = fmax(lo, -h / v);
        else if (v < 0)
            hi = fmin(hi, -h / v);
        else if (h <= 0)
            return 0;
        const double k = outer * outer;
        const double a = v * v - k, l = h * v - k * b, c = h * h - k * q;
        const double d = l * l - a * c;
        if (fabs(a) < 1e-10) {
            if (l > 0)
                lo = fmax(lo, -0.5 * c / l);
            else if (l < 0)
                hi = fmin(hi, -0.5 * c / l);
            else if (c < 0)
                return 0;
        } else if (d <= 0) {
            if (a < 0)
                return 0;
        } else {
            const double center = -l / a, half = sqrt(d) / fabs(a);
            if (a < 0) {
                lo = fmax(lo, center - half);
                hi = fmin(hi, center + half);
            } else if (v > 0)
                lo = fmax(lo, center + half);
            else
                hi = fmin(hi, center - half);
        }
        if (lo >= hi)
            return 0;
    }
    /** Importance sampling without atan/tan. Map t+b to u=x/(r+|x|).
     * The Jacobian cancels the light's inverse square falloff. */
    s->radius = sqrt(closest + fmax(0.04, spread * spread));
    s->first = (lo + b) / (s->radius + fabs(lo + b));
    double end = (hi + b) / (s->radius + fabs(hi + b));
    s->step = (end - s->first) / samples;
    return s->step > 0;
}

static inline double tenon_beam_sample(const Shaft* s, int i, double b, double q, double h,
                                       double v, double range2, double inner, double outer,
                                       double density, double start, double* at, double* distance) {
    double u = s->first + (i + 0.5) * s->step;
    double t = 1.0 - fabs(u), x = s->radius * u / t;
    *at = x - b;
    double r2 = fmax(1e-6, q - b * b + x * x);
    *distance = sqrt(r2);
    double light = 1.0;
    if (outer > 0) {
        const double cosine = (h + v * *at) / *distance;
        double k = fmin(1.0, fmax(0.0, (cosine - outer) / (inner - outer)));
        light = k * k * (3 - 2 * k);
    }
    const double edge = fmax(0.0, 1.0 - r2 / range2);
    /** Henyey-Greenstein phase function at g = 0.34, single scattering. */
    double p = fmax(0.4356, 1.1156 + 0.68 * x / *distance);
    double phase = 0.070377 / (p * sqrt(p));
    double trans = exp(-density * (*distance + fmax(0.0, *at - start)));
    return density * phase * trans * edge * edge * light * s->step / (s->radius * (t * t + u * u));
}
#endif
