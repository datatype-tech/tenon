#ifndef TENON_REPORT_H
#define TENON_REPORT_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
/* Compare two equally sized captures. summary holds 256 bins of maximum
 * RGBA8 channel error, the over-tolerance box [left, top, right, bottom)
 * and the index of the first peak. Caller supplies 261 words, (width+1)
 * bytes per row for map, and optionally 8 bytes per pixel for samples. */
int32_t tenon_compare_png(const uint8_t* before, int32_t n, const uint8_t* after, int32_t m,
                          int32_t width, int32_t height, int32_t tolerance, uint32_t* summary,
                          uint8_t* map, uint8_t* samples);
/* At most one trace (0) and one inspection (1) per renderer. */
int32_t tenon_report_open(int64_t id, int32_t kind, const char* path);
int32_t tenon_report_event(int64_t id, int32_t stage, int32_t index, double start, double ms);
int32_t tenon_report_script(int64_t id, int32_t index, double time, const char* sample);
int32_t tenon_report_write(int64_t id, const char* data);
int32_t tenon_report_close(int64_t id, int32_t publish);
#ifdef __cplusplus
}
#endif
#endif
