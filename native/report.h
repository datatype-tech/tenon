#ifndef TENON_REPORT_H
#define TENON_REPORT_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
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
