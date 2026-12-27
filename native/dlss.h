#ifndef TENON_DLSS_API_H
#define TENON_DLSS_API_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
/* compiled() describes the build. create() also checks the device and NGX runtime. */
int32_t tenon_dlss_compiled(void);
int64_t tenon_dlss_create(int32_t backend, int32_t device_index);
int32_t tenon_dlss_evaluate(int64_t frame, double seconds, int32_t reset);
#ifdef __cplusplus
}
#endif
#endif
