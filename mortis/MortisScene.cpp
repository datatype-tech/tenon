#include "mortis/MortisScene.h"

#include <cstring>

#include "render/VulkanContext.h"

namespace tenon::mortis {
namespace {

struct TriangleVertex {
    float position[3];
};

constexpr TriangleVertex kTriangle[3] = {
    {{0.0f, -0.55f, 0.0f}},
    {{0.55f, 0.55f, 0.0f}},
    {{-0.55f, 0.55f, 0.0f}},
};
constexpr uint32_t kTriangleIndices[3] = {0, 1, 2};

} // namespace

bool MortisScene::initialize(VulkanContext& context, std::string& error)
{
    if (!context.rayTracingEnabled()) {
        error = "device does not have ray tracing enabled";
        return false;
    }
    functions_ = context.rayTracingFunctions();
    if (!createGeometry(context, error)) {
        return false;
    }
    if (!createBottomLevel(context, error)) {
        return false;
    }
    if (!createTopLevel(context, error)) {
        return false;
    }
    return true;
}

void MortisScene::shutdown(VkDevice device) noexcept
{
    if (tlas_ != VK_NULL_HANDLE) {
        functions_.destroyAccelerationStructure(device, tlas_, nullptr);
        tlas_ = VK_NULL_HANDLE;
    }
    if (blas_ != VK_NULL_HANDLE) {
        functions_.destroyAccelerationStructure(device, blas_, nullptr);
        blas_ = VK_NULL_HANDLE;
    }
    tlas_scratch_.destroy(device);
    tlas_buffer_.destroy(device);
    blas_scratch_.destroy(device);
    blas_buffer_.destroy(device);
    instances_.destroy(device);
    indices_.destroy(device);
    vertices_.destroy(device);
}

bool MortisScene::createGeometry(VulkanContext& context, std::string& error)
{
    const VkBufferUsageFlags usage =
        VK_BUFFER_USAGE_ACCELERATION_STRUCTURE_BUILD_INPUT_READ_ONLY_BIT_KHR |
        VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT |
        VK_BUFFER_USAGE_STORAGE_BUFFER_BIT;
    if (!createHostVisibleBuffer(context.physical_device(), context.device(),
                                 sizeof(kTriangle), usage, vertices_, error) ||
        !createHostVisibleBuffer(context.physical_device(), context.device(),
                                 sizeof(kTriangleIndices), usage, indices_,
                                 error) ||
        !createHostVisibleBuffer(context.physical_device(), context.device(),
                                 sizeof(VkAccelerationStructureInstanceKHR),
                                 usage, instances_, error)) {
        return false;
    }
    std::memcpy(vertices_.mapped, kTriangle, sizeof(kTriangle));
    std::memcpy(indices_.mapped, kTriangleIndices, sizeof(kTriangleIndices));
    return true;
}

bool MortisScene::createBottomLevel(VulkanContext& context, std::string& error)
{
    VkAccelerationStructureGeometryTrianglesDataKHR triangles{};
    triangles.sType =
        VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_GEOMETRY_TRIANGLES_DATA_KHR;
    triangles.vertexFormat = VK_FORMAT_R32G32B32_SFLOAT;
    triangles.vertexData.deviceAddress = vertices_.address(context.device());
    triangles.vertexStride = sizeof(TriangleVertex);
    triangles.maxVertex = 2;
    triangles.indexType = VK_INDEX_TYPE_UINT32;
    triangles.indexData.deviceAddress = indices_.address(context.device());

    VkAccelerationStructureGeometryKHR geometry{};
    geometry.sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_GEOMETRY_KHR;
    geometry.geometryType = VK_GEOMETRY_TYPE_TRIANGLES_KHR;
    geometry.geometry.triangles = triangles;
    geometry.flags = VK_GEOMETRY_OPAQUE_BIT_KHR;

    VkAccelerationStructureBuildGeometryInfoKHR build{};
    build.sType =
        VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_BUILD_GEOMETRY_INFO_KHR;
    build.type = VK_ACCELERATION_STRUCTURE_TYPE_BOTTOM_LEVEL_KHR;
    build.flags = VK_BUILD_ACCELERATION_STRUCTURE_PREFER_FAST_TRACE_BIT_KHR;
    build.mode = VK_BUILD_ACCELERATION_STRUCTURE_MODE_BUILD_KHR;
    build.geometryCount = 1;
    build.pGeometries = &geometry;

    const uint32_t primitive_count = 1;
    VkAccelerationStructureBuildSizesInfoKHR sizes{};
    sizes.sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_BUILD_SIZES_INFO_KHR;
    functions_.getBuildSizes(
        context.device(), VK_ACCELERATION_STRUCTURE_BUILD_TYPE_DEVICE_KHR,
        &build, &primitive_count, &sizes);

    if (!createAcceleration(context, sizes.accelerationStructureSize,
                            VK_ACCELERATION_STRUCTURE_TYPE_BOTTOM_LEVEL_KHR,
                            blas_buffer_, blas_, error)) {
        return false;
    }
    if (!createBuffer(context.physical_device(), context.device(),
                      sizes.buildScratchSize,
                      VK_BUFFER_USAGE_STORAGE_BUFFER_BIT |
                          VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT,
                      VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT, blas_scratch_,
                      error)) {
        return false;
    }

    build.dstAccelerationStructure = blas_;
    build.scratchData.deviceAddress = blas_scratch_.address(context.device());
    return buildAcceleration(context, build, primitive_count, error);
}

bool MortisScene::createTopLevel(VulkanContext& context, std::string& error)
{
    VkAccelerationStructureDeviceAddressInfoKHR address_info{};
    address_info.sType =
        VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_DEVICE_ADDRESS_INFO_KHR;
    address_info.accelerationStructure = blas_;
    const VkDeviceAddress blas_address =
        functions_.getDeviceAddress(context.device(), &address_info);

    VkAccelerationStructureInstanceKHR instance{};
    instance.transform.matrix[0][0] = 1.0f;
    instance.transform.matrix[1][1] = 1.0f;
    instance.transform.matrix[2][2] = 1.0f;
    instance.instanceCustomIndex = 0;
    instance.mask = 0xFF;
    instance.instanceShaderBindingTableRecordOffset = 0;
    instance.flags = VK_GEOMETRY_INSTANCE_TRIANGLE_FACING_CULL_DISABLE_BIT_KHR;
    instance.accelerationStructureReference = blas_address;
    std::memcpy(instances_.mapped, &instance, sizeof(instance));

    VkAccelerationStructureGeometryInstancesDataKHR instances{};
    instances.sType =
        VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_GEOMETRY_INSTANCES_DATA_KHR;
    instances.arrayOfPointers = VK_FALSE;
    instances.data.deviceAddress = instances_.address(context.device());

    VkAccelerationStructureGeometryKHR geometry{};
    geometry.sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_GEOMETRY_KHR;
    geometry.geometryType = VK_GEOMETRY_TYPE_INSTANCES_KHR;
    geometry.geometry.instances = instances;

    VkAccelerationStructureBuildGeometryInfoKHR build{};
    build.sType =
        VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_BUILD_GEOMETRY_INFO_KHR;
    build.type = VK_ACCELERATION_STRUCTURE_TYPE_TOP_LEVEL_KHR;
    build.flags = VK_BUILD_ACCELERATION_STRUCTURE_PREFER_FAST_TRACE_BIT_KHR;
    build.mode = VK_BUILD_ACCELERATION_STRUCTURE_MODE_BUILD_KHR;
    build.geometryCount = 1;
    build.pGeometries = &geometry;

    const uint32_t primitive_count = 1;
    VkAccelerationStructureBuildSizesInfoKHR sizes{};
    sizes.sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_BUILD_SIZES_INFO_KHR;
    functions_.getBuildSizes(
        context.device(), VK_ACCELERATION_STRUCTURE_BUILD_TYPE_DEVICE_KHR,
        &build, &primitive_count, &sizes);

    if (!createAcceleration(context, sizes.accelerationStructureSize,
                            VK_ACCELERATION_STRUCTURE_TYPE_TOP_LEVEL_KHR,
                            tlas_buffer_, tlas_, error)) {
        return false;
    }
    if (!createBuffer(context.physical_device(), context.device(),
                      sizes.buildScratchSize,
                      VK_BUFFER_USAGE_STORAGE_BUFFER_BIT |
                          VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT,
                      VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT, tlas_scratch_,
                      error)) {
        return false;
    }

    build.dstAccelerationStructure = tlas_;
    build.scratchData.deviceAddress = tlas_scratch_.address(context.device());
    return buildAcceleration(context, build, primitive_count, error);
}

bool MortisScene::createAcceleration(VulkanContext& context, VkDeviceSize size,
                                     VkAccelerationStructureTypeKHR type,
                                     MortisBuffer& buffer,
                                     VkAccelerationStructureKHR& acceleration,
                                     std::string& error)
{
    if (!createBuffer(context.physical_device(), context.device(), size,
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
    if (functions_.createAccelerationStructure(context.device(), &info,
                                                nullptr, &acceleration) !=
        VK_SUCCESS) {
        error = "vkCreateAccelerationStructureKHR failed";
        return false;
    }
    return true;
}

bool MortisScene::buildAcceleration(
    VulkanContext& context, VkAccelerationStructureBuildGeometryInfoKHR& build,
    uint32_t primitive_count, std::string& error)
{
    VkCommandPoolCreateInfo pool_info{};
    pool_info.sType = VK_STRUCTURE_TYPE_COMMAND_POOL_CREATE_INFO;
    pool_info.flags = VK_COMMAND_POOL_CREATE_TRANSIENT_BIT;
    pool_info.queueFamilyIndex = context.queue_family();
    VkCommandPool pool = VK_NULL_HANDLE;
    if (vkCreateCommandPool(context.device(), &pool_info, nullptr, &pool) !=
        VK_SUCCESS) {
        error = "failed to create acceleration build command pool";
        return false;
    }

    VkCommandBufferAllocateInfo alloc{};
    alloc.sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_ALLOCATE_INFO;
    alloc.commandPool = pool;
    alloc.level = VK_COMMAND_BUFFER_LEVEL_PRIMARY;
    alloc.commandBufferCount = 1;
    VkCommandBuffer command = VK_NULL_HANDLE;
    if (vkAllocateCommandBuffers(context.device(), &alloc, &command) !=
        VK_SUCCESS) {
        vkDestroyCommandPool(context.device(), pool, nullptr);
        error = "failed to allocate acceleration build command buffer";
        return false;
    }

    VkCommandBufferBeginInfo begin{};
    begin.sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO;
    begin.flags = VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT;
    VkAccelerationStructureBuildRangeInfoKHR range{};
    range.primitiveCount = primitive_count;
    const VkAccelerationStructureBuildRangeInfoKHR* ranges = &range;

    vkBeginCommandBuffer(command, &begin);
    functions_.cmdBuild(command, 1, &build, &ranges);
    vkEndCommandBuffer(command);

    VkSubmitInfo submit{};
    submit.sType = VK_STRUCTURE_TYPE_SUBMIT_INFO;
    submit.commandBufferCount = 1;
    submit.pCommandBuffers = &command;
    if (vkQueueSubmit(context.graphics_queue(), 1, &submit, VK_NULL_HANDLE) !=
            VK_SUCCESS ||
        vkQueueWaitIdle(context.graphics_queue()) != VK_SUCCESS) {
        vkDestroyCommandPool(context.device(), pool, nullptr);
        error = "acceleration structure build submission failed";
        return false;
    }
    vkDestroyCommandPool(context.device(), pool, nullptr);
    return true;
}

} // namespace tenon::mortis
