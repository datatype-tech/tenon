#ifndef TENON_FILM_H
#define TENON_FILM_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif

/** Save immediately after tracing and before any reconstruction. A read returns
 * a CPU frame owned by the caller, to be released with tenon_rt_destroy. */
int32_t tenon_film_write(int64_t id, const char* file, int32_t tone, double display_ev,
                         int32_t filter, double grade_ev, double contrast, double saturation,
                         double temperature, double vignette, double bloom, double shutter,
                         int32_t fxaa, int32_t style, int32_t strength);
int64_t tenon_film_open(const char* file);
/** 0..5 grade channels, 6 display EV, 7 tone, 8 denoiser, 9..13 width, height,
 * samples per stratum, strata per axis and max bounces. 14..17 shutter, FXAA,
 * display filter and strength. */
double tenon_film_setting(int64_t id, int32_t channel);
int32_t tenon_film_scratch(int64_t id);
/** Enable once per raw frame. Supply the sample variance of the mean luminance. */
int32_t tenon_film_analyze(int64_t id);
int32_t tenon_film_variance(int64_t id, int32_t pixel, double variance);

#ifdef __cplusplus
}
#endif
#endif
