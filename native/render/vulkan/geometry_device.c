#include "geometry.h"

void geometry_release(Device* d, Acceleration* object) {
    if (object->handle)
        d->vkDestroyAccelerationStructureKHR(d->device, object->handle, NULL);
    buffer_free(d, &object->storage);
    *object = (Acceleration){0};
}

static VkAccelerationStructureBuildGeometryInfoKHR description(const GeometryBuild* job) {
    bool top = job->geometry.geometryType == VK_GEOMETRY_TYPE_INSTANCES_KHR;
    return (VkAccelerationStructureBuildGeometryInfoKHR){
        .sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_BUILD_GEOMETRY_INFO_KHR,
        .type = top ? VK_ACCELERATION_STRUCTURE_TYPE_TOP_LEVEL_KHR
                    : VK_ACCELERATION_STRUCTURE_TYPE_BOTTOM_LEVEL_KHR,
        .flags = VK_BUILD_ACCELERATION_STRUCTURE_PREFER_FAST_TRACE_BIT_KHR |
                 (job->dynamic ? VK_BUILD_ACCELERATION_STRUCTURE_ALLOW_UPDATE_BIT_KHR : 0),
        .mode = VK_BUILD_ACCELERATION_STRUCTURE_MODE_BUILD_KHR,
        .geometryCount = 1,
        .pGeometries = &job->geometry};
}

/** Size the entire batch before recording. A new TLAS can reuse its backing allocation. */
bool geometry_prepare(Gpu* g, GeometryBuild* job, uint64_t* scratch) {
    Device* d = &g->d;
    Acceleration* a = job->target;
    VkAccelerationStructureBuildGeometryInfoKHR build = description(job);
    VkAccelerationStructureBuildSizesInfoKHR sizes = {
        .sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_BUILD_SIZES_INFO_KHR};
    d->vkGetAccelerationStructureBuildSizesKHR(
        d->device, VK_ACCELERATION_STRUCTURE_BUILD_TYPE_DEVICE_KHR, &build, &job->count, &sizes);
    if (job->update && (!a->handle || a->storage.size < sizes.accelerationStructureSize))
        job->update = false;
    uint64_t required = job->update ? sizes.updateScratchSize : sizes.buildScratchSize;
    if (*scratch < required)
        *scratch = required;
    if (a->handle && a->storage.size >= sizes.accelerationStructureSize)
        return true;
    geometry_release(d, a);
    VkBufferUsageFlags usage = VK_BUFFER_USAGE_ACCELERATION_STRUCTURE_STORAGE_BIT_KHR |
                               VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT;
    if (!buffer_create(d, &a->storage, sizes.accelerationStructureSize, usage, false))
        return false;
    VkAccelerationStructureCreateInfoKHR create = {
        .sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_CREATE_INFO_KHR,
        .buffer = a->storage.buffer,
        .size = a->storage.size,
        .type = build.type};
    if (!VK_OK(d->vkCreateAccelerationStructureKHR(d->device, &create, NULL, &a->handle)))
        return false;
    VkAccelerationStructureDeviceAddressInfoKHR query = {
        .sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_DEVICE_ADDRESS_INFO_KHR,
        .accelerationStructure = a->handle};
    a->reference = d->vkGetAccelerationStructureDeviceAddressKHR(d->device, &query);
    return a->reference != 0;
}

/** Each command uses the same scratch memory. Include both reads and writes in the
 * dependency before reusing it. The TLAS is the last command in every nonempty batch. */
static void record(Gpu* g, const GeometryBuild* job, VkDeviceAddress scratch) {
    VkAccelerationStructureBuildGeometryInfoKHR build = description(job);
    build.dstAccelerationStructure = job->target->handle;
    if (job->update) {
        build.srcAccelerationStructure = job->target->handle;
        build.mode = VK_BUILD_ACCELERATION_STRUCTURE_MODE_UPDATE_KHR;
    }
    build.scratchData.deviceAddress = scratch;
    VkAccelerationStructureBuildRangeInfoKHR range = {.primitiveCount = job->count};
    const VkAccelerationStructureBuildRangeInfoKHR* ranges[] = {&range};
    g->d.vkCmdBuildAccelerationStructuresKHR(g->cmd, 1, &build, ranges);
    bool top = build.type == VK_ACCELERATION_STRUCTURE_TYPE_TOP_LEVEL_KHR;
    VkAccessFlags access = VK_ACCESS_ACCELERATION_STRUCTURE_READ_BIT_KHR |
                           VK_ACCESS_ACCELERATION_STRUCTURE_WRITE_BIT_KHR;
    VkMemoryBarrier barrier = {.sType = VK_STRUCTURE_TYPE_MEMORY_BARRIER,
                               .srcAccessMask = access,
                               .dstAccessMask = top ? VK_ACCESS_ACCELERATION_STRUCTURE_READ_BIT_KHR
                                                    : access};
    vkCmdPipelineBarrier(g->cmd, VK_PIPELINE_STAGE_ACCELERATION_STRUCTURE_BUILD_BIT_KHR,
                         top ? VK_PIPELINE_STAGE_RAY_TRACING_SHADER_BIT_KHR
                             : VK_PIPELINE_STAGE_ACCELERATION_STRUCTURE_BUILD_BIT_KHR,
                         0, 1, &barrier, 0, NULL, 0, NULL);
}

bool geometry_submit(Gpu* g, GeometryBuild* jobs, unsigned count, uint64_t scratch) {
    Device* d = &g->d;
    VkDeviceSize alignment = d->accel.minAccelerationStructureScratchOffsetAlignment;
    Buffer temporary = {0};
    VkBufferUsageFlags usage = VK_BUFFER_USAGE_STORAGE_BUFFER_BIT |
                               VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT;
    if (!buffer_create(d, &temporary, scratch + alignment, usage, false))
        return false;
    bool ok = commands_begin(g);
    if (ok) {
        VkDeviceAddress aligned = align_up(temporary.address, alignment);
        for (unsigned i = 0; i < count; ++i)
            record(g, jobs + i, aligned);
        gpu_time_mark(g, TIME_BUILD);
        ok = commands_submit(g);
    }
    buffer_free(d, &temporary);
    return ok;
}
