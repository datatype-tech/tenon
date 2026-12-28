#include "gpu.h"
#include <string.h>

static void drop_handle(Device* d, Acceleration* a) {
    if (a->handle)
        d->vkDestroyAccelerationStructureKHR(d->device, a->handle, NULL);
    a->handle = VK_NULL_HANDLE;
}

static void drop(Device* d, Acceleration* a) {
    drop_handle(d, a);
    buffer_free(d, &a->storage);
    buffer_free(d, &a->scratch);
}

void acceleration_free(Gpu* g) {
    drop(&g->d, &g->tlas);
    drop(&g->d, &g->blas);
    buffer_free(&g->d, &g->vertices);
    buffer_free(&g->d, &g->instance);
}

static bool build(Gpu* g, Acceleration* a, VkAccelerationStructureTypeKHR type,
                  VkAccelerationStructureGeometryKHR geometry, uint32_t count) {
    Device* d = &g->d;
    VkAccelerationStructureBuildGeometryInfoKHR build_info = {
        .sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_BUILD_GEOMETRY_INFO_KHR,
        .type = type,
        .flags = VK_BUILD_ACCELERATION_STRUCTURE_PREFER_FAST_TRACE_BIT_KHR,
        .mode = VK_BUILD_ACCELERATION_STRUCTURE_MODE_BUILD_KHR,
        .geometryCount = 1,
        .pGeometries = &geometry};
    VkAccelerationStructureBuildSizesInfoKHR sizes = {
        .sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_BUILD_SIZES_INFO_KHR};
    d->vkGetAccelerationStructureBuildSizesKHR(
        d->device, VK_ACCELERATION_STRUCTURE_BUILD_TYPE_DEVICE_KHR, &build_info, &count, &sizes);
    const uint32_t address = VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT;
    VkDeviceSize alignment = d->accel.minAccelerationStructureScratchOffsetAlignment;
    if (!buffer_create(d, &a->storage, sizes.accelerationStructureSize,
                       VK_BUFFER_USAGE_ACCELERATION_STRUCTURE_STORAGE_BIT_KHR | address, false) ||
        !buffer_create(d, &a->scratch, sizes.buildScratchSize + alignment,
                       VK_BUFFER_USAGE_STORAGE_BUFFER_BIT | address, false))
        return false;
    VkAccelerationStructureCreateInfoKHR create = {
        .sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_CREATE_INFO_KHR,
        .buffer = a->storage.buffer,
        .size = sizes.accelerationStructureSize,
        .type = type};
    if (!VK_OK(d->vkCreateAccelerationStructureKHR(d->device, &create, NULL, &a->handle)))
        return false;
    build_info.dstAccelerationStructure = a->handle;
    build_info.scratchData.deviceAddress = align_up(a->scratch.address, alignment);
    VkAccelerationStructureBuildRangeInfoKHR range = {.primitiveCount = count};
    const VkAccelerationStructureBuildRangeInfoKHR* ranges[] = {&range};
    d->vkCmdBuildAccelerationStructuresKHR(g->cmd, 1, &build_info, ranges);
    VkMemoryBarrier barrier = {.sType = VK_STRUCTURE_TYPE_MEMORY_BARRIER,
                               .srcAccessMask = VK_ACCESS_ACCELERATION_STRUCTURE_WRITE_BIT_KHR,
                               .dstAccessMask = VK_ACCESS_ACCELERATION_STRUCTURE_READ_BIT_KHR};
    vkCmdPipelineBarrier(g->cmd, VK_PIPELINE_STAGE_ACCELERATION_STRUCTURE_BUILD_BIT_KHR,
                         type == VK_ACCELERATION_STRUCTURE_TYPE_BOTTOM_LEVEL_KHR
                             ? VK_PIPELINE_STAGE_ACCELERATION_STRUCTURE_BUILD_BIT_KHR
                             : VK_PIPELINE_STAGE_RAY_TRACING_SHADER_BIT_KHR,
                         0, 1, &barrier, 0, NULL, 0, NULL);
    return true;
}

bool acceleration_build(Gpu* g, const Frame* frame) {
    Device* d = &g->d;
    // Prior submissions completed before this build. Keep the mapped vertex
    // buffer and BLAS/TLAS allocations across LOD changes and moving objects.
    drop_handle(d, &g->tlas);
    drop_handle(d, &g->blas);
    size_t bytes = frame->triangles * 3u * sizeof(Vertex);
    if (bytes > d->properties.limits.maxStorageBufferRange ||
        frame->triangles > d->accel.maxPrimitiveCount) {
        fprintf(stderr, "Tenon: triangle buffer exceeds device limit\n");
        return false;
    }
    const uint32_t usage = VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT |
                           VK_BUFFER_USAGE_ACCELERATION_STRUCTURE_BUILD_INPUT_READ_ONLY_BIT_KHR;
    if (!buffer_create(d, &g->vertices, bytes, usage | VK_BUFFER_USAGE_STORAGE_BUFFER_BIT, true) ||
        !buffer_create(d, &g->instance, sizeof(VkAccelerationStructureInstanceKHR), usage, true))
        return false;
    if (!buffer_vertices(d, &g->vertices, frame->vertices, bytes) || !commands_begin(g))
        return false;
    VkAccelerationStructureGeometryKHR mesh = {
        .sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_GEOMETRY_KHR,
        .geometryType = VK_GEOMETRY_TYPE_TRIANGLES_KHR,
        .flags = 0, // Raygen forces opaque traversal when no cutouts are active.
        .geometry.triangles = {
            .sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_GEOMETRY_TRIANGLES_DATA_KHR,
            .vertexFormat = VK_FORMAT_R32G32B32_SFLOAT,
            .vertexData.deviceAddress = g->vertices.address,
            .vertexStride = sizeof(Vertex),
            .maxVertex = 3 * frame->triangles - 1,
            .indexType = VK_INDEX_TYPE_NONE_KHR}};
    if (!build(g, &g->blas, VK_ACCELERATION_STRUCTURE_TYPE_BOTTOM_LEVEL_KHR, mesh,
               frame->triangles))
        return false;

    VkAccelerationStructureDeviceAddressInfoKHR query = {
        .sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_DEVICE_ADDRESS_INFO_KHR,
        .accelerationStructure = g->blas.handle};
    VkAccelerationStructureInstanceKHR instance = {
        .transform.matrix = {{1, 0, 0, 0}, {0, 1, 0, 0}, {0, 0, 1, 0}},
        .mask = 0xff,
        .flags = VK_GEOMETRY_INSTANCE_TRIANGLE_FACING_CULL_DISABLE_BIT_KHR,
        .accelerationStructureReference =
            d->vkGetAccelerationStructureDeviceAddressKHR(d->device, &query)};
    if (!instance.accelerationStructureReference)
        return false;
    memcpy(g->instance.mapped, &instance, sizeof(instance));
    if (!buffer_sync(d, &g->instance, false))
        return false;
    VkAccelerationStructureGeometryKHR instances = {
        .sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_GEOMETRY_KHR,
        .geometryType = VK_GEOMETRY_TYPE_INSTANCES_KHR,
        .geometry.instances = {
            .sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_GEOMETRY_INSTANCES_DATA_KHR,
            .data.deviceAddress = g->instance.address}};
    if (!build(g, &g->tlas, VK_ACCELERATION_STRUCTURE_TYPE_TOP_LEVEL_KHR, instances, 1) ||
        !commands_submit(g))
        return false;
    buffer_free(d, &g->blas.scratch);
    buffer_free(d, &g->tlas.scratch);
    return true;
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
    return buffer_vertices(&g->d, &g->vertices, f->vertices, bytes) && buffer_sync(&g->d, &g->nodes, false);
}
