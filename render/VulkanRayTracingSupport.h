#pragma once

#include <vulkan/vulkan.h>

namespace tenon {

struct RayTracingSupport {
    bool supported = false;
    bool has_spirv_1_4 = false;
    VkPhysicalDeviceBufferDeviceAddressFeatures buffer_device_address{};
    VkPhysicalDeviceAccelerationStructureFeaturesKHR acceleration_structure{};
    VkPhysicalDeviceRayTracingPipelineFeaturesKHR ray_tracing_pipeline{};
    VkPhysicalDeviceRayTracingPipelinePropertiesKHR pipeline_properties{};
    VkPhysicalDeviceAccelerationStructurePropertiesKHR
        acceleration_structure_properties{};
};

bool hasDeviceExtension(VkPhysicalDevice device, const char* name);
RayTracingSupport queryRayTracingSupport(VkPhysicalDevice device);

} // namespace tenon
