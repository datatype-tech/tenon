#ifndef TENON_BINDING_RANGE_H
#define TENON_BINDING_RANGE_H
#include <stdint.h>

/** Cache a visible object's run only for the corresponding geometry revision and triangle count. */
typedef struct {
    int64_t revision;
    uint32_t triangles, first, count;
    int32_t object;
} BindingRange;

enum { BINDING_SPANS = 8 };
typedef struct {
    uint32_t first, end;
} BindingSpan;

/** A ninth disjoint edit requests a full comparison on the next upload. */
typedef struct {
    BindingRange cache[64];
    BindingSpan spans[BINDING_SPANS];
    uint32_t count;
} BindingChanges;
#endif
