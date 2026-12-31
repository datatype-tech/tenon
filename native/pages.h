#ifndef TENON_PAGES_H
#define TENON_PAGES_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
/** Cache budgets are decoded KiB and newly read pages per visibility pass. */
int64_t tenon_pages_open(const char* path, int32_t kib, int32_t rate);
void tenon_pages_close(int64_t stream);
/** Soft shared graphics target in KiB, or zero for automatic heap feedback. */
int32_t tenon_pages_capacity(int64_t frame, int32_t target);
int64_t tenon_pages_memory(int64_t frame, int32_t key);
int32_t tenon_pages_plan(int64_t stream, int32_t slots);
int32_t tenon_pages_begin(int64_t stream);
int64_t tenon_pages_total(int32_t key);
int64_t tenon_pages_metric(int64_t stream, int32_t field);
double tenon_pages_node(int64_t stream, int32_t page, int32_t field);
/** 1 = both child pages pinned, 0 = keep parent, -1 = invalid page / I/O error. */
int32_t tenon_pages_request(int64_t stream, int32_t page);
int32_t tenon_pages_matrix(int64_t id, int32_t slot, double a, double b, double c, double d,
                           double e, double f, double g, double h, double i, double j, double k,
                           double l);
int32_t tenon_pages_draw(int64_t stream, int32_t page, int64_t frame, int32_t material,
                         int32_t object);

/** Offline writer, one build at a time. A failed or cancelled build removes
 * its incomplete file and never replaces a previously published asset. */
int32_t tenon_pages_create(const char* path, int32_t pages, int32_t vertices, int32_t faces);
int32_t tenon_pages_cluster(int32_t left, int32_t right, int32_t faces, double x, double y,
                            double z, double radius, double error);
int32_t tenon_pages_corner(int32_t source, double x, double y, double z, double nx, double ny,
                           double nz, double u, double v, double s, double t);
int32_t tenon_pages_finish(int32_t commit);
#ifdef __cplusplus
}
#endif
#endif
