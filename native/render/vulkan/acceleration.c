#include "geometry.h"
#include <inttypes.h>
#include <stdlib.h>
#include <string.h>

void acceleration_free(Gpu* g) {
    geometry_release(&g->d, &g->tlas);
    geometry_release(&g->d, &g->blas);
    geometry_destroy(g);
    buffer_free(&g->d, &g->vertices);
    buffer_free(&g->d, &g->instance);
    g->stats = (GeometryStats){0};
    g->all_changed = g->single_frames = 0;
}

static GeometryBuild bottom(Gpu* g, Acceleration* target, uint32_t first, uint32_t count) {
    VkDeviceAddress offset = (VkDeviceAddress)first * 3 * sizeof(Vertex);
    VkAccelerationStructureGeometryKHR geometry = {
        .sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_GEOMETRY_KHR,
        .geometryType = VK_GEOMETRY_TYPE_TRIANGLES_KHR,
        .geometry.triangles = {
            .sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_GEOMETRY_TRIANGLES_DATA_KHR,
            .vertexFormat = VK_FORMAT_R32G32B32_SFLOAT,
            .vertexData.deviceAddress = g->vertices.address + offset,
            .vertexStride = sizeof(Vertex),
            .maxVertex = 3 * count - 1,
            .indexType = VK_INDEX_TYPE_NONE_KHR}};
    bool dynamic = !g->geometry && g->single_frames;
    bool update = dynamic && target->handle && target->mutable_count == count && target->refits < 12;
    return (GeometryBuild){geometry, target, count, dynamic, update};
}

static GeometryBuild top(Gpu* g, unsigned count) {
    VkAccelerationStructureGeometryKHR geometry = {
        .sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_GEOMETRY_KHR,
        .geometryType = VK_GEOMETRY_TYPE_INSTANCES_KHR,
        .geometry.instances = {
            .sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_GEOMETRY_INSTANCES_DATA_KHR,
            .data.deviceAddress = g->instance.address}};
    return (GeometryBuild){geometry, &g->tlas, count, false, false};
}

/** Hit shaders add the custom index to gl_PrimitiveID. Material, object, normal, UV
 * and previous-position attributes always come from the current packed vertex array. */
static VkAccelerationStructureInstanceKHR instance(VkDeviceAddress address, uint32_t first) {
    return (VkAccelerationStructureInstanceKHR){
        .transform.matrix = {{1, 0, 0, 0}, {0, 1, 0, 0}, {0, 0, 1, 0}},
        .instanceCustomIndex = first,
        .mask = 0xff,
        .flags = VK_GEOMETRY_INSTANCE_TRIANGLE_FACING_CULL_DISABLE_BIT_KHR,
        .accelerationStructureReference = address};
}

static bool build(Gpu* g, const Frame* frame) {
    GeometryCache* c = g->geometry;
    unsigned groups = c ? c->count : 1;
    uint32_t usage = VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT |
                     VK_BUFFER_USAGE_ACCELERATION_STRUCTURE_BUILD_INPUT_READ_ONLY_BIT_KHR;
    if (!buffer_create(&g->d, &g->instance, sizeof(VkAccelerationStructureInstanceKHR) * groups,
                       usage, true))
        return false;
    VkAccelerationStructureInstanceKHR* list = g->instance.mapped;
    uint64_t scratch = 0;
    GeometryBuild jobs[MAX_GROUPS + 1];
    unsigned count = 0;
    for (unsigned i = 0; i < groups; ++i) {
        GeometrySpan span = c ? c->active[i] : (GeometrySpan){0, frame->triangles, 0};
        Acceleration* a = c ? &c->entries[span.slot].blas : &g->blas;
        if (!c || !a->handle) {
            jobs[count] = bottom(g, a, span.first, span.count);
            if (!geometry_prepare(g, jobs + count++, &scratch))
                return false;
        }
        list[i] = instance(a->reference, span.first);
    }
    jobs[count] = top(g, groups);
    if (!buffer_sync(&g->d, &g->instance, false) ||
        !geometry_prepare(g, jobs + count, &scratch) ||
        !geometry_submit(g, jobs, count + 1, scratch)) {
        g->blas.mutable_count = 0;
        return false;
    }
    if (!c) {
        g->stats.refit = jobs[0].update;
        g->blas.mutable_count = jobs[0].dynamic ? frame->triangles : 0;
        g->blas.refits = jobs[0].update ? g->blas.refits + 1 : 0;
    }
    return true;
}

/** Sustained deformation of every object makes many independent builds wasteful.
 * Allow an A/B/A route to return before suspending the cache. Probe again periodically. */
static bool partitioned(Gpu* g, const Frame* f, bool same_size, bool* same) {
    if (!same_size || g->vertices.written < g->vertices.valid * 7 / 8)
        g->single_frames = 0;
    if (g->single_frames) {
        --g->single_frames;
        return false;
    }
    if (!geometry_plan(g, f, same))
        return false;
    if (g->stats.reused_faces * 8 >= f->triangles)
        g->all_changed = 0;
    else if (++g->all_changed >= 3) {
        g->all_changed = 0;
        g->single_frames = 32;
        return false;
    }
    return true;
}

bool acceleration_build(Gpu* g, const Frame* frame) {
    Device* d = &g->d;
    size_t bytes = frame->triangles * 3u * sizeof(Vertex);
    if (!frame->triangles || bytes > d->properties.limits.maxStorageBufferRange ||
        frame->triangles > d->accel.maxPrimitiveCount)
        return false;
    const uint32_t usage = VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT |
                           VK_BUFFER_USAGE_ACCELERATION_STRUCTURE_BUILD_INPUT_READ_ONLY_BIT_KHR |
                           VK_BUFFER_USAGE_STORAGE_BUFFER_BIT;
    bool same_size = g->vertices.valid == bytes;
    if (!buffer_create(d, &g->vertices, bytes, usage, true) ||
        !buffer_vertices(d, &g->vertices, frame->vertices, bytes))
        return false;
    g->stats = (GeometryStats){0};
    const char* single = getenv("TENON_SINGLE_BLAS");
    bool same = false;
    bool groups = !single || strcmp(single, "1");
    if (!groups)
        g->single_frames = 0;
    if (groups && same_size && !g->vertices.written && g->geometry && g->tlas.handle) {
        acceleration_reused(g, frame);
        return true;
    }
    if (groups && partitioned(g, frame, same_size, &same)) {
        geometry_release(d, &g->blas);
        geometry_trim(g, frame);
        g->stats.same = same;
        if (same || build(g, frame))
            return true;
        fprintf(stderr, "Tenon: retrying geometry with a single acceleration structure\n");
    }
    if (g->geometry) {
        geometry_release(d, &g->tlas);
        geometry_destroy(g);
    }
    g->stats = (GeometryStats){.instances = 1, .built = 1, .built_faces = frame->triangles};
    return build(g, frame);
}

void acceleration_reused(Gpu* g, const Frame* f) {
    g->stats.evicted = g->all_changed = 0;
    geometry_trim(g, f);
    unsigned n = g->geometry ? g->geometry->count : 1;
    g->stats = (GeometryStats){.instances = n, .reused = n, .reused_faces = f->triangles,
                               .evicted = g->stats.evicted, .inactive = g->stats.inactive, .same = true};
}

void geometry_trace(const Gpu* g, FILE* out) {
    GeometryStats s = g->stats;
    if (!g->d.compute && s.instances)
        fprintf(out, ",\"geometry\":{\"instances\":%u,\"built\":%u,\"reused\":%u,"
                     "\"builtFaces\":%u,\"reusedFaces\":%u,\"evicted\":%u,"
                     "\"inactiveBytes\":%" PRIu64 ",\"retainedTop\":%s,\"grouped\":%s,\"refit\":%s}",
                s.instances, s.built, s.reused, s.built_faces, s.reused_faces,
                s.evicted, s.inactive, s.same ? "true" : "false", g->geometry ? "true" : "false",
                s.refit ? "true" : "false");
}

bool upload_compute(Gpu* g, const Frame* f) {
    const size_t bytes = f->triangles * 3u * sizeof(Vertex);
    const size_t nodes = f->node_count * sizeof(TraversalNode);
    const uint32_t limit = g->d.properties.limits.maxStorageBufferRange;
    if (!f->node_count || f->node_count != 2 * f->triangles - 1 ||
        f->nodes[0].skip != f->node_count || nodes > limit || bytes > limit ||
        !buffer_create(&g->d, &g->vertices, bytes, VK_BUFFER_USAGE_STORAGE_BUFFER_BIT, true) ||
        !buffer_create(&g->d, &g->nodes, nodes, VK_BUFFER_USAGE_STORAGE_BUFFER_BIT, true))
        return false;
    memcpy(g->nodes.mapped, f->nodes, nodes);
    return buffer_vertices(&g->d, &g->vertices, f->vertices, bytes) &&
           buffer_sync(&g->d, &g->nodes, false);
}
