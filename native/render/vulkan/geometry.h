#ifndef TENON_VULKAN_GEOMETRY_H
#define TENON_VULKAN_GEOMETRY_H
#include "gpu.h"

/** Prefer cuts at object boundaries. Keep both the instance count and the number of
 * allocation objects bounded on scenes that submit many small procedural shapes. */
enum { MAX_GROUPS = 128, GEOMETRY_SLOTS = MAX_GROUPS * 2, LARGE_GROUP = 8192 };

typedef struct {
    uint32_t first, count, slot;
} GeometrySpan;

typedef struct {
    Acceleration blas;
    float* xyz;
    uint64_t key, last;
    uint32_t count;
} GeometryEntry;

typedef struct GeometryCache {
    GeometryEntry entries[GEOMETRY_SLOTS];
    GeometrySpan active[MAX_GROUPS];
    uint32_t count;
    uint64_t epoch, budget;
    float* positions;
    size_t capacity;
} GeometryCache;

typedef struct {
    VkAccelerationStructureGeometryKHR geometry;
    Acceleration* target;
    uint32_t count;
    bool dynamic, update;
} GeometryBuild;

void geometry_release(Device* d, Acceleration* object);
void geometry_destroy(Gpu* g);
void geometry_trim(Gpu* g, const Frame* frame);
bool geometry_plan(Gpu* g, const Frame* frame, bool* same);
uint64_t geometry_bytes(const Gpu* g);
void geometry_trace(const Gpu* g, FILE* out);
bool geometry_prepare(Gpu* g, GeometryBuild* job, uint64_t* scratch);
bool geometry_submit(Gpu* g, GeometryBuild* jobs, unsigned count, uint64_t scratch);
#endif
