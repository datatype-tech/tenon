#include "render/VulkanRayTracingSupport.h"

#include <cstring>
#include <vector>

namespace tenon {

bool hasDeviceExtension(VkPhysicalDevice device, const char* name)
{
    uint32_t count = 0;
    if (vkEnumerateDeviceExtensionProperties(device, nullptr, &count, nullptr) !=
        VK_SUCCESS) {
        return false;
    }
    std::vector<VkExtensionProperties> extensions(count);
    if (count > 0 &&
        vkEnumerateDeviceExtensionProperties(device, nullptr, &count,
                                             extensions.data()) != VK_SUCCESS) {
        return false;
    }
    for (const VkExtensionProperties& extension : extensions) {
        if (std::strcmp(extension.extensionName, name) == 0) {
            return true;
        }
    }
    return false;
}

RayTracingSupport queryRayTracingSupport(VkPhysicalDevice device)
{
    RayTracingSupport support;
    support.buffer_device_address.sType =
        VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_BUFFER_DEVICE_ADDRESS_FEATURES;
    support.acceleration_structure.sType =
        VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_ACCELERATION_STRUCTURE_FEATURES_KHR;
    support.ray_tracing_pipeline.sType =
        VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_RAY_TRACING_PIPELINE_FEATURES_KHR;
    support.pipeline_properties.sType =
        VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_RAY_TRACING_PIPELINE_PROPERTIES_KHR;
    support.acceleration_structure_properties.sType =
        VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_ACCELERATION_STRUCTURE_PROPERTIES_KHR;

    VkPhysicalDeviceProperties2 properties{};
    properties.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_PROPERTIES_2;
    support.pipeline_properties.pNext =
        &support.acceleration_structure_properties;
    properties.pNext = &support.pipeline_properties;
    vkGetPhysicalDeviceProperties2(device, &properties);

    VkPhysicalDeviceFeatures2 features{};
    features.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_FEATURES_2;
    support.buffer_device_address.pNext = &support.acceleration_structure;
    support.acceleration_structure.pNext = &support.ray_tracing_pipeline;
    features.pNext = &support.buffer_device_address;
    vkGetPhysicalDeviceFeatures2(device, &features);

    const bool has_accel = hasDeviceExtension(
        device, VK_KHR_ACCELERATION_STRUCTURE_EXTENSION_NAME);
    const bool has_pipeline = hasDeviceExtension(
        device, VK_KHR_RAY_TRACING_PIPELINE_EXTENSION_NAME);
    const bool has_deferred = hasDeviceExtension(
        device, VK_KHR_DEFERRED_HOST_OPERATIONS_EXTENSION_NAME);
    const bool has_bda = hasDeviceExtension(
        device, VK_KHR_BUFFER_DEVICE_ADDRESS_EXTENSION_NAME);

    support.has_spirv_1_4 =
        hasDeviceExtension(device, VK_KHR_SPIRV_1_4_EXTENSION_NAME);
    support.supported = has_accel && has_pipeline && has_deferred && has_bda &&
                        support.buffer_device_address.bufferDeviceAddress ==
                            VK_TRUE &&
                        support.acceleration_structure.accelerationStructure ==
                            VK_TRUE &&
                        support.ray_tracing_pipeline.rayTracingPipeline ==
                            VK_TRUE;
    return support;
}

} // namespace tenon
