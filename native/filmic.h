#ifndef TENON_FILMIC_H
#define TENON_FILMIC_H
#include <math.h>

/** Keep in sync with engine/render/filmic.bid. Inputs include exposure. */
static inline void tenon_filmic(double* red, double* green, double* blue) {
    const double r = fmax(*red, 0.0);
    const double g = fmax(*green, 0.0);
    const double b = fmax(*blue, 0.0);
    const double y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const double gain = (1.92 * y + 0.10) / (y * (1.92 * y + 1.10) + 0.175);
    const double value = y * gain;
    const double headroom = 1.0 - value;
    const double delta = fmax(r, fmax(g, b)) * gain - value;
    double sat = 1.0;
    if (delta > 0.55 * headroom) {
        const double excess = delta - 0.55 * headroom;
        const double span = 0.45 * headroom;
        sat = (0.55 * headroom + span * excess / (span + excess)) / delta;
    }
    const double s = gain * sat, gray = value * (1.0 - sat);
    *red = gray + r * s;
    *green = gray + g * s;
    *blue = gray + b * s;
}
#endif
