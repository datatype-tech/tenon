#ifndef TENON_TRAVERSAL_API_H
#define TENON_TRAVERSAL_API_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif

/** Mapped storage for the Bid-built tree. begin returns dirty primitive count, 0 if reusable. */
int32_t tenon_traversal_begin(int64_t id);
double tenon_traversal_position(int64_t id, int32_t vertex, int32_t axis);
int32_t tenon_traversal_node(int64_t id, int32_t index, int32_t skip, int32_t primitive, double x0,
                             double y0, double z0, double x1, double y1, double z1);

#ifdef __cplusplus
}
#endif
#endif
