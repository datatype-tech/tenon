#ifndef TENON_SAMPLE_NOISE_HPP
#define TENON_SAMPLE_NOISE_HPP
#include "../vector.hpp"

namespace tenon {
/** A center ray is a useful guide on the focus plane. At high defocus it
 * may land on a leaf or a specular wire that contributed very little to
 * the sampled radiance. Fade out material and geometry guidance there. */
struct Aperture {
    double power, inverse;
    explicit Aperture(const Scene& scene) {
        const auto& c = scene.current;
        double up = std::sqrt(dot(xyz(c.up), xyz(c.up)));
        power = up > 0 && c.origin.w == 0 ? c.lens.x * scene.height * 0.5 / up : 0;
        inverse = c.lens.y > 0 ? 1.0 / c.lens.y : 0;
    }
    double blur(double depth) const {
        double pixels = power * std::abs((depth > 0 ? 1.0 / depth : 0) - inverse);
        return std::clamp((pixels - 0.70) / 2.25, 0.0, 1.0);
    }
};

inline V modulation(const Pixel& p, double blur) {
    /** Keep black materials finite. A partial demodulation also leaves
     * untinted specular highlights on dark textured objects. */
    double t = (1 - blur) * 0.88;
    return V{1 - t, 1 - t, 1 - t} + xyz(p.albedo_distance) * t;
}

/** Variance is measured on the raw film. Keep it immutable for inspection.
 * A one-byte relative standard error survives the RGB ping-pong passes. */
inline double uncertainty(double variance, double luminance) {
    return std::clamp(std::sqrt(variance) / (0.012 + luminance), 0., 1.);
}

inline double gloss(const Pixel& pixel, double blur) {
    /** A narrow reflection can change by several stops between adjacent
     * pixels. Defocus makes the center-ray roughness a less reliable guide. */
    return std::clamp((0.18 - pixel.normal_roughness.w) * 10, 0., 1.) * (1 - 0.55 * blur);
}

struct Highlights {
    double first = 0, second = 0;
    void observe(double light) {
        if (light > first) {
            second = first;
            first = light;
        } else if (light > second) {
            second = light;
        }
    }

    /** A single hot path gives an error close to the pixel's own luminance.
     * Keep steady lights and protect thin bright strokes with nearby support. */
    double gain(double value, double upper, double silhouette, double error, double shine) const {
        double local = (0.5 + 0.5 * shine) * (0.65 * first + 0.70 * second);
        double limit = std::max({1.6 * upper + 0.012, local, silhouette});
        if (value <= limit)
            return 1;
        double reject = std::clamp((error - 0.15 - 0.125 * shine) * 3.2, 0., 1.);
        return 1 - reject * (1 - limit / value);
    }
};

/** Both pixels contribute uncertainty to the range kernel. Scale the relative
 * errors by the current wavelet luminance after albedo demodulation. A small
 * sample-count prior keeps flat, undersampled shadows from locking onto zero. */
struct RangeKernel {
    double frequency, prior, floor, scale, center, confidence;
    const uint8_t* errors;

    RangeKernel(const Pixel& pixel, int i, const uint8_t* rates, int step, double sigma,
                double blur, double y)
        : frequency(step), prior(sigma * (0.65 + pixel.normal_roughness.w * 0.6 + blur * 0.72)),
          floor(0), scale(0), center(0), confidence(1), errors(rates) {
        if (rates) {
            const double shine = gloss(pixel, blur);
            const double error = rates[i] / 255.;
            frequency = step == 1 ? 1. : step == 2 ? 2.46 : 6.06;
            prior *= 0.23 + 0.25 * shine;
            floor = 0.28 * shine * 255;
            scale = (1.65 - 0.84 * shine) / 255;
            const double risk = (error - 0.10 - 0.18 * shine) * (2 - 0.3 * shine);
            confidence -= 0.90 * std::clamp(risk, 0., 1.);
        }
        center = spread(i, y);
    }

    double spread(int i, double y) const {
        double noise = errors ? std::max(0., errors[i] - floor) * scale : 0.;
        return (y + 0.035) * (prior + noise);
    }

    double distance(int id, double y0, double y1) const {
        return (y0 - y1) * frequency / (center + spread(id, y1));
    }
};
} /** namespace tenon */
#endif
