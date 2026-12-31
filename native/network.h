#ifndef TENON_NETWORK_H
#define TENON_NETWORK_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif

/** One in-flight POST per endpoint. The game thread owns public handles.
 * poll: 1 idle, 0 working, HTTP status on completion, negative on failure.
 * next: next UTF-8 scalar, 0 at end, -1 on invalid or incomplete data. */
int64_t tenon_network_open(const char* endpoint, int32_t timeout_ms);
int32_t tenon_network_post(int64_t handle, const char* text);
int32_t tenon_network_poll(int64_t handle);
int32_t tenon_network_next(int64_t handle);
void tenon_network_close(int64_t handle);

#ifdef __cplusplus
}
#endif
#endif
