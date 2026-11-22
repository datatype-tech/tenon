#pragma once

#include <string>

#include <vulkan/vulkan.h>

namespace tenon {

// The loader is not required to export extension entry points. Vulkan code
// must ask the loader/device for them explicitly. These pointers are loaded
// once per logical device and are null when the device has no RT support.
struct RayTracingFunctions {
    PFN_vkCreateAccelerationStructureKHR createAccelerationStructure = nullptr;
    PFN_vkDestroyAccelerationStructureKHR destroyAccelerationStructure = nullptr;
    PFN_vkGetAccelerationStructureBuildSizesKHR getBuildSizes = nullptr;
    PFN_vkCmdBuildAccelerationStructuresKHR cmdBuild = nullptr;
    PFN_vkGetAccelerationStructureDeviceAddressKHR getDeviceAddress = nullptr;
    PFN_vkCreateRayTracingPipelinesKHR createPipelines = nullptr;
    PFN_vkGetRayTracingShaderGroupHandlesKHR getGroupHandles = nullptr;
    PFN_vkCmdTraceRaysKHR cmdTraceRays = nullptr;
};

bool loadRayTracingFunctions(VkInstance instance, VkDevice device,
                             RayTracingFunctions& functions);

} // namespace tenon
