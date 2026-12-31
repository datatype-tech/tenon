#ifndef TENON_GRADE_H
#define TENON_GRADE_H
#include <math.h>

typedef struct {
    double gain, slope, saturation, red, blue, vignette, bloom;
} TenonGrade;

static inline int tenon_grade_init(TenonGrade* p, double ev, double contrast, double saturation,
                                   double temperature, double vignette, double bloom) {
    if (!(fabs(ev) <= 12 && contrast >= 0.25 && contrast <= 2 && saturation >= 0 &&
          saturation <= 3 && fabs(temperature) <= 1 && vignette >= 0 && vignette <= 1 &&
          bloom >= 0 && bloom <= 2))
        return 0;
    p->gain = exp2(ev);
    p->slope = contrast - 1;
    p->saturation = saturation;
    p->red = exp2(temperature * 0.47);
    p->blue = exp2(-temperature * 0.68);
    p->vignette = vignette;
    p->bloom = bloom;
    return 1;
}

static inline void tenon_grade(const TenonGrade* p, double u, double v, double* r, double* g,
                               double* b) {
    *r *= p->red;
    *b *= p->blue;
    double y = fmax(0.0, 0.2126 * *r + 0.7152 * *g + 0.0722 * *b);
    double t = fmin(1.0, fmax(0.0, (u * u + v * v - 0.085) / 1.595));
    double gain = p->gain * (1 - p->vignette * t * t * (3 - 2 * t));
    if (p->slope != 0)
        gain *= pow(fmin(1000.0, fmax(0.001, y / 0.18)), p->slope);
    *r = fmax(0.0, y + p->saturation * (*r - y)) * gain;
    *g = fmax(0.0, y + p->saturation * (*g - y)) * gain;
    *b = fmax(0.0, y + p->saturation * (*b - y)) * gain;
}
#endif
