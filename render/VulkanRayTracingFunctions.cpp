#include "render/VulkanRayTracingFunctions.h"

namespace tenon {
namespace {

template <typename Function>
Function device_function(VkDevice device, const char* name)
{
    return reinterpret_cast<Function>(vkGetDeviceProcAddr(device, name));
}

} // namespace

bool loadRayTracingFunctions(VkInstance /*instance*/, VkDevice device,
                             RayTracingFunctions& functions)
{
    functions.createAccelerationStructure =
        device_function<PFN_vkCreateAccelerationStructureKHR>(
            device, "vkCreateAccelerationStructureKHR");
    functions.destroyAccelerationStructure =
        device_function<PFN_vkDestroyAccelerationStructureKHR>(
            device, "vkDestroyAccelerationStructureKHR");
    functions.getBuildSizes =
        device_function<PFN_vkGetAccelerationStructureBuildSizesKHR>(
            device, "vkGetAccelerationStructureBuildSizesKHR");
    functions.cmdBuild =
        device_function<PFN_vkCmdBuildAccelerationStructuresKHR>(
            device, "vkCmdBuildAccelerationStructuresKHR");
    functions.getDeviceAddress =
        device_function<PFN_vkGetAccelerationStructureDeviceAddressKHR>(
            device, "vkGetAccelerationStructureDeviceAddressKHR");
    functions.createPipelines =
        device_function<PFN_vkCreateRayTracingPipelinesKHR>(
            device, "vkCreateRayTracingPipelinesKHR");
    functions.getGroupHandles =
        device_function<PFN_vkGetRayTracingShaderGroupHandlesKHR>(
            device, "vkGetRayTracingShaderGroupHandlesKHR");
    functions.cmdTraceRays = device_function<PFN_vkCmdTraceRaysKHR>(
        device, "vkCmdTraceRaysKHR");

    return functions.createAccelerationStructure != nullptr &&
           functions.destroyAccelerationStructure != nullptr &&
           functions.getBuildSizes != nullptr &&
           functions.cmdBuild != nullptr &&
           functions.getDeviceAddress != nullptr &&
           functions.createPipelines != nullptr &&
           functions.getGroupHandles != nullptr &&
           functions.cmdTraceRays != nullptr;
}

} // namespace tenon
