#ifndef TENON_DLSS_API_H
#define TENON_DLSS_API_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
/** Provider discovery never opens a device or loads a shared library.
 * @return 0 for disabled, 1 for linked NGX, 2 for a module candidate or 3 for a missing module.
 */
int32_t tenon_dlss_provider(void);
/** Whether an NGX provider can be attempted. A device must still pass runtime checks. */
int32_t tenon_dlss_compiled(void);
int64_t tenon_dlss_create(int32_t backend, int32_t device_index);
/**
 * Create the requested features before rendering. Presets 1 to 5 select driver dimensions.
 * @param mode Zero infers the preset from the explicit input dimensions.
 * @param multiplier Zero disables frame generation. 2 to 6 includes the rendered frame.
 * @return An owned frame handle, or zero if this combination is unavailable.
 */
int64_t tenon_dlss_open(int32_t backend, int32_t index, int32_t mode, int32_t rr,
                        int32_t multiplier, int32_t width, int32_t height, int32_t input_width,
                        int32_t input_height);
/** Choose the multiplier per real-frame pair, within the NGX limit.
 * @param target Desired presentations per second (30..1000), or zero for display refresh.
 */
int64_t tenon_dlss_adaptive(int32_t backend, int32_t index, int32_t mode, int32_t rr,
                            int32_t target, int32_t width, int32_t height, int32_t input_width,
                            int32_t input_height);
/**
 * Configure a provider and request a model hint for the selected SR or RR preset.
 * @param model ASCII letter (J–M for SR, D–F for RR), or zero for the driver default.
 * @param multiplier Use -1 for adaptive frame generation or an explicit fixed multiplier.
 * @param target Refresh target for adaptive mode. Other modes take zero.
 */
int64_t tenon_dlss_profile(int32_t backend, int32_t index, int32_t mode, int32_t rr,
                           int32_t multiplier, int32_t target, int32_t model, int32_t width,
                           int32_t height, int32_t input_width, int32_t input_height);
/**
 * Create an adaptive render input at fixed output size. Uses a preset other than DLAA.
 * @param goal Desired rate of real rendering, excluding display pacing and generated frames.
 */
int64_t tenon_dlss_dynamic(int32_t backend, int32_t index, int32_t mode, int32_t rr,
                           int32_t multiplier, int32_t target, int32_t model, int32_t width,
                           int32_t height, int32_t goal);
/** Submit the time of the completed frame. Updated input dimensions apply to the next frame. */
int32_t tenon_dlss_feedback(int64_t frame, double seconds);
/** Width and height of the next input (0, 1) and the adaptive minimum (2, 3). */
int32_t tenon_dlss_dimension(int64_t frame, int32_t axis);
int32_t tenon_dlss_evaluate(int64_t frame, double seconds, int32_t reset);
#ifdef __cplusplus
}
#endif
#endif
