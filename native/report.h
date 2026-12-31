#ifndef TENON_REPORT_H
#define TENON_REPORT_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
/** Compare two equally sized captures. summary holds 256 bins of maximum
 * RGBA8 channel error, the over-tolerance box [left, top, right, bottom)
 * and the index of the first peak. Caller supplies 261 words, (width+1)
 * bytes per row for map, and optionally 8 bytes per pixel for samples. */
int32_t tenon_compare_png(const uint8_t* before, int32_t n, const uint8_t* after, int32_t m,
                          int32_t width, int32_t height, int32_t tolerance, uint32_t* summary,
                          uint8_t* map, uint8_t* samples);
typedef struct {
    double mae, mse, temporal, changed, ssim, block_mae, block_ssim;
    int32_t peak, x, y;
} TenonFrameScore;

/** Compare two RGB8 or RGBA8 PNGs in output pixel space. Ignore alpha.
 * @param region Four integers giving the left, top, width and height of the crop.
 * @param history Zero-initialized RGB residuals, updated after a successful pair.
 * @param samples Number of signed 16-bit entries in history, exactly three per crop pixel.
 * @param result Channel statistics and the highest-MAE 8 by 8 block in full image coordinates.
 * @return One on success. Ignore temporal for the first pair and across sequence gaps.
 */
int32_t tenon_score_png(const uint8_t* current, int32_t n, const uint8_t* reference, int32_t m,
                        int32_t width, int32_t height, const int32_t* region, int16_t* history,
                        int32_t samples, TenonFrameScore* result);

/** At most one trace (0) and one inspection (1) per renderer. */
int32_t tenon_report_open(int64_t id, int32_t kind, const char* path);
int32_t tenon_report_event(int64_t id, int32_t stage, int32_t index, double start, double ms);
int32_t tenon_report_script(int64_t id, int32_t index, double time, const char* sample);
int32_t tenon_report_write(int64_t id, const char* data);
int32_t tenon_report_close(int64_t id, int32_t publish);
#ifdef __cplusplus
}
#endif
#endif
