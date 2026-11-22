#include "render/VulkanOfflineScene.h"

#include <cstring>

#include "render/VulkanContext.h"

namespace tenon::render {
namespace {

bool createAcceleration(VulkanContext& context, VkDeviceSize size,
                        VkAccelerationStructureTypeKHR type,
                        mortis::MortisBuffer& buffer,
                        VkAccelerationStructureKHR& acceleration,
                        std::string& error)
{
    if (!mortis::createBuffer(
            context.physical_device(), context.device(), size,
            VK_BUFFER_USAGE_ACCELERATION_STRUCTURE_STORAGE_BIT_KHR |
                VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT,
            VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT, buffer, error)) {
        return false;
    }
    VkAccelerationStructureCreateInfoKHR info{};
    info.sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_CREATE_INFO_KHR;
    info.buffer = buffer.buffer;
    info.offset = 0;
    info.size = size;
    info.type = type;
    if (context.rayTracingFunctions().createAccelerationStructure(
            context.device(), &info, nullptr, &acceleration) != VK_SUCCESS) {
        error = "vkCreateAccelerationStructureKHR failed";
        return false;
    }
    return true;
}

bool submitBuild(VulkanContext& context, VkCommandBuffer command,
                 std::string& error)
{
    VkSubmitInfo submit{};
    submit.sType = VK_STRUCTURE_TYPE_SUBMIT_INFO;
    submit.commandBufferCount = 1;
    submit.pCommandBuffers = &command;
    if (vkQueueSubmit(context.graphics_queue(), 1, &submit, VK_NULL_HANDLE) !=
        VK_SUCCESS) {
        error = "acceleration structure build submission failed";
        return false;
    }
    if (vkQueueWaitIdle(context.graphics_queue()) != VK_SUCCESS) {
        error = "waiting for acceleration structure build failed";
        return false;
    }
    return true;
}

} // namespace

bool VulkanOfflineScene::buildAccelerations(VulkanContext& context,
                                            std::string& error)
{
    const VkDevice device = context.device();
    const size_t mesh_count = cpu_meshes_.size();
    if (mesh_count == 0 || mesh_count > UINT32_MAX ||
        cpu_instances_.size() != tlas_instances_.size()) {
        error = "offline scene has no geometry to accelerate";
        return false;
    }
    blas_.assign(mesh_count, VK_NULL_HANDLE);
    blas_buffers_.resize(mesh_count);
    blas_scratch_.resize(mesh_count);
    std::vector<VkAccelerationStructureGeometryKHR> geometries(mesh_count);
    std::vector<VkAccelerationStructureBuildGeometryInfoKHR> builds(mesh_count);
    std::vector<VkAccelerationStructureBuildRangeInfoKHR> ranges(mesh_count);
    std::vector<const VkAccelerationStructureBuildRangeInfoKHR*> range_ptrs(
        mesh_count);
    const VkDeviceAddress positions_address = positions_.address(device);
    const VkDeviceAddress indices_address = indices_.address(device);

    for (size_t mesh_index = 0; mesh_index < mesh_count; ++mesh_index) {
        const VulkanOfflineGpuMesh& mesh = cpu_meshes_[mesh_index];
        const uint32_t next_vertex = mesh_index + 1 < mesh_count
            ? cpu_meshes_[mesh_index + 1].vertex_offset
            : total_vertices_;
        VkAccelerationStructureGeometryTrianglesDataKHR triangles{};
        triangles.sType =
            VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_GEOMETRY_TRIANGLES_DATA_KHR;
        triangles.vertexFormat = VK_FORMAT_R32G32B32_SFLOAT;
        triangles.vertexData.deviceAddress =
            positions_address + static_cast<VkDeviceSize>(mesh.vertex_offset) *
                                    4u * sizeof(float);
        triangles.vertexStride = 4u * sizeof(float);
        triangles.maxVertex = next_vertex - mesh.vertex_offset - 1u;
        triangles.indexType = VK_INDEX_TYPE_UINT32;
        triangles.indexData.deviceAddress =
            indices_address +
            static_cast<VkDeviceSize>(mesh.index_offset) * sizeof(uint32_t);

        geometries[mesh_index].sType =
            VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_GEOMETRY_KHR;
        geometries[mesh_index].geometryType = VK_GEOMETRY_TYPE_TRIANGLES_KHR;
        geometries[mesh_index].geometry.triangles = triangles;
        geometries[mesh_index].flags = VK_GEOMETRY_OPAQUE_BIT_KHR;

        VkAccelerationStructureBuildGeometryInfoKHR& build =
            builds[mesh_index];
        build.sType =
            VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_BUILD_GEOMETRY_INFO_KHR;
        build.type = VK_ACCELERATION_STRUCTURE_TYPE_BOTTOM_LEVEL_KHR;
        build.flags = VK_BUILD_ACCELERATION_STRUCTURE_PREFER_FAST_TRACE_BIT_KHR;
        build.mode = VK_BUILD_ACCELERATION_STRUCTURE_MODE_BUILD_KHR;
        build.geometryCount = 1;
        build.pGeometries = &geometries[mesh_index];

        const uint32_t primitive_count = primitive_counts_[mesh_index];
        VkAccelerationStructureBuildSizesInfoKHR sizes{};
        sizes.sType =
            VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_BUILD_SIZES_INFO_KHR;
        functions_.getBuildSizes(device,
                                 VK_ACCELERATION_STRUCTURE_BUILD_TYPE_DEVICE_KHR,
                                 &build, &primitive_count, &sizes);
        if (!createAcceleration(context, sizes.accelerationStructureSize,
                                VK_ACCELERATION_STRUCTURE_TYPE_BOTTOM_LEVEL_KHR,
                                blas_buffers_[mesh_index], blas_[mesh_index],
                                error)) {
            return false;
        }
        if (!mortis::createBuffer(
                context.physical_device(), device, sizes.buildScratchSize,
                VK_BUFFER_USAGE_STORAGE_BUFFER_BIT |
                    VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT,
                VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT,
                blas_scratch_[mesh_index], error)) {
            return false;
        }
        build.dstAccelerationStructure = blas_[mesh_index];
        build.scratchData.deviceAddress =
            blas_scratch_[mesh_index].address(device);
        ranges[mesh_index].primitiveCount = primitive_count;
        range_ptrs[mesh_index] = &ranges[mesh_index];
    }

    std::vector<VkDeviceAddress> blas_addresses(mesh_count);
    for (size_t mesh_index = 0; mesh_index < mesh_count; ++mesh_index) {
        VkAccelerationStructureDeviceAddressInfoKHR address_info{};
        address_info.sType =
            VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_DEVICE_ADDRESS_INFO_KHR;
        address_info.accelerationStructure = blas_[mesh_index];
        blas_addresses[mesh_index] =
            functions_.getDeviceAddress(device, &address_info);
    }

    const VkDeviceSize instance_bytes =
        static_cast<VkDeviceSize>(tlas_instances_.size()) *
        sizeof(VkAccelerationStructureInstanceKHR);
    if (!mortis::createHostVisibleBuffer(
            context.physical_device(), device, instance_bytes,
            VK_BUFFER_USAGE_ACCELERATION_STRUCTURE_BUILD_INPUT_READ_ONLY_BIT_KHR |
                VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT,
            tlas_instance_buffer_, error)) {
        return false;
    }
    auto* instance_data = static_cast<VkAccelerationStructureInstanceKHR*>(
        tlas_instance_buffer_.mapped);
    for (size_t index = 0; index < tlas_instances_.size(); ++index) {
        instance_data[index] = tlas_instances_[index];
        instance_data[index].accelerationStructureReference =
            blas_addresses[cpu_instances_[index].mesh_index];
    }

    VkAccelerationStructureGeometryInstancesDataKHR instances{};
    instances.sType =
        VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_GEOMETRY_INSTANCES_DATA_KHR;
    instances.arrayOfPointers = VK_FALSE;
    instances.data.deviceAddress = tlas_instance_buffer_.address(device);
    VkAccelerationStructureGeometryKHR tlas_geometry{};
    tlas_geometry.sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_GEOMETRY_KHR;
    tlas_geometry.geometryType = VK_GEOMETRY_TYPE_INSTANCES_KHR;
    tlas_geometry.geometry.instances = instances;

    VkAccelerationStructureBuildGeometryInfoKHR tlas_build{};
    tlas_build.sType =
        VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_BUILD_GEOMETRY_INFO_KHR;
    tlas_build.type = VK_ACCELERATION_STRUCTURE_TYPE_TOP_LEVEL_KHR;
    tlas_build.flags = VK_BUILD_ACCELERATION_STRUCTURE_PREFER_FAST_TRACE_BIT_KHR;
    tlas_build.mode = VK_BUILD_ACCELERATION_STRUCTURE_MODE_BUILD_KHR;
    tlas_build.geometryCount = 1;
    tlas_build.pGeometries = &tlas_geometry;
    const uint32_t tlas_primitive_count =
        static_cast<uint32_t>(tlas_instances_.size());
    VkAccelerationStructureBuildSizesInfoKHR tlas_sizes{};
    tlas_sizes.sType =
        VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_BUILD_SIZES_INFO_KHR;
    functions_.getBuildSizes(device,
                             VK_ACCELERATION_STRUCTURE_BUILD_TYPE_DEVICE_KHR,
                             &tlas_build, &tlas_primitive_count, &tlas_sizes);
    if (!createAcceleration(context, tlas_sizes.accelerationStructureSize,
                            VK_ACCELERATION_STRUCTURE_TYPE_TOP_LEVEL_KHR,
                            tlas_buffer_, tlas_, error)) {
        return false;
    }
    if (!mortis::createBuffer(context.physical_device(), device,
                              tlas_sizes.buildScratchSize,
                              VK_BUFFER_USAGE_STORAGE_BUFFER_BIT |
                                  VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT,
                              VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT,
                              tlas_scratch_, error)) {
        return false;
    }
    tlas_build.dstAccelerationStructure = tlas_;
    tlas_build.scratchData.deviceAddress = tlas_scratch_.address(device);
    VkAccelerationStructureBuildRangeInfoKHR tlas_range{};
    tlas_range.primitiveCount = tlas_primitive_count;
    const VkAccelerationStructureBuildRangeInfoKHR* tlas_range_ptr =
        &tlas_range;

    VkCommandPoolCreateInfo pool_info{};
    pool_info.sType = VK_STRUCTURE_TYPE_COMMAND_POOL_CREATE_INFO;
    pool_info.flags = VK_COMMAND_POOL_CREATE_TRANSIENT_BIT;
    pool_info.queueFamilyIndex = context.queue_family();
    VkCommandPool pool = VK_NULL_HANDLE;
    if (vkCreateCommandPool(device, &pool_info, nullptr, &pool) != VK_SUCCESS) {
        error = "failed to create acceleration build command pool";
        return false;
    }
    VkCommandBufferAllocateInfo allocation{};
    allocation.sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_ALLOCATE_INFO;
    allocation.commandPool = pool;
    allocation.level = VK_COMMAND_BUFFER_LEVEL_PRIMARY;
    allocation.commandBufferCount = 1;
    VkCommandBuffer command = VK_NULL_HANDLE;
    if (vkAllocateCommandBuffers(device, &allocation, &command) != VK_SUCCESS) {
        vkDestroyCommandPool(device, pool, nullptr);
        error = "failed to allocate acceleration build command buffer";
        return false;
    }
    VkCommandBufferBeginInfo begin{};
    begin.sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO;
    begin.flags = VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT;
    bool ok = vkBeginCommandBuffer(command, &begin) == VK_SUCCESS;
    if (ok) {
        functions_.cmdBuild(command, static_cast<uint32_t>(mesh_count),
                            builds.data(), range_ptrs.data());
        VkMemoryBarrier barrier{};
        barrier.sType = VK_STRUCTURE_TYPE_MEMORY_BARRIER;
        barrier.srcAccessMask = VK_ACCESS_ACCELERATION_STRUCTURE_WRITE_BIT_KHR;
        barrier.dstAccessMask = VK_ACCESS_ACCELERATION_STRUCTURE_READ_BIT_KHR;
        vkCmdPipelineBarrier(command,
                             VK_PIPELINE_STAGE_ACCELERATION_STRUCTURE_BUILD_BIT_KHR,
                             VK_PIPELINE_STAGE_ACCELERATION_STRUCTURE_BUILD_BIT_KHR,
                             0, 1, &barrier, 0, nullptr, 0, nullptr);
        functions_.cmdBuild(command, 1, &tlas_build, &tlas_range_ptr);
        ok = vkEndCommandBuffer(command) == VK_SUCCESS;
    }
    if (!ok) {
        vkDestroyCommandPool(device, pool, nullptr);
        error = "failed to record acceleration structure build";
        return false;
    }
    ok = submitBuild(context, command, error);
    vkDestroyCommandPool(device, pool, nullptr);
    return ok;
}

} // namespace tenon::render
