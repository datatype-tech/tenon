#include "render/VulkanContext.h"

#include <cstring>
#include <vector>

#include "render/VulkanRayTracingSupport.h"

namespace tenon {
namespace {

int device_score(VkPhysicalDeviceType type)
{
    switch (type) {
    case VK_PHYSICAL_DEVICE_TYPE_DISCRETE_GPU:
        return 3;
    case VK_PHYSICAL_DEVICE_TYPE_INTEGRATED_GPU:
        return 2;
    default:
        return 1;
    }
}

bool supports_swapchain(VkPhysicalDevice device)
{
    return hasDeviceExtension(device, VK_KHR_SWAPCHAIN_EXTENSION_NAME);
}

} // namespace

bool VulkanContext::pick_physical_device(std::string& error)
{
    uint32_t count = 0;
    if (vkEnumeratePhysicalDevices(instance_, &count, nullptr) != VK_SUCCESS ||
        count == 0) {
        error = "no Vulkan physical devices";
        return false;
    }

    std::vector<VkPhysicalDevice> devices(count);
    if (vkEnumeratePhysicalDevices(instance_, &count, devices.data()) !=
        VK_SUCCESS) {
        error = "failed to enumerate Vulkan physical devices";
        return false;
    }

    VkPhysicalDevice best = VK_NULL_HANDLE;
    int best_score = 0;
    uint32_t best_family = 0;
    RayTracingSupport best_rt;

    for (VkPhysicalDevice device : devices) {
        uint32_t family = 0;
        if (!find_queue_family(device, family, surface_required_) ||
            (surface_required_ && !supports_swapchain(device))) {
            continue;
        }
        VkPhysicalDeviceProperties properties{};
        vkGetPhysicalDeviceProperties(device, &properties);
        RayTracingSupport rt = queryRayTracingSupport(device);
        int score = device_score(properties.deviceType);
        if (rt.supported) {
            score += 10;
        }
        if (best == VK_NULL_HANDLE || score > best_score) {
            best = device;
            best_score = score;
            best_family = family;
            best_rt = rt;
        }
    }

    if (best == VK_NULL_HANDLE) {
        error = surface_required_
                    ? "no Vulkan device supports graphics and presentation"
                    : "no Vulkan device supports a graphics queue";
        return false;
    }

    physical_device_ = best;
    queue_family_ = best_family;
    ray_tracing_supported_ = best_rt.supported;
    ray_tracing_properties_ = best_rt.pipeline_properties;
    acceleration_structure_properties_ =
        best_rt.acceleration_structure_properties;
    vkGetPhysicalDeviceProperties(physical_device_, &properties_);
    return true;
}

bool VulkanContext::create_device(std::string& error)
{
    float priority = 1.0f;
    VkDeviceQueueCreateInfo queue_info{};
    queue_info.sType = VK_STRUCTURE_TYPE_DEVICE_QUEUE_CREATE_INFO;
    queue_info.queueFamilyIndex = queue_family_;
    queue_info.queueCount = 1;
    queue_info.pQueuePriorities = &priority;

    RayTracingSupport rt = queryRayTracingSupport(physical_device_);
    std::vector<const char*> extensions;
    if (surface_required_) {
        extensions.push_back(VK_KHR_SWAPCHAIN_EXTENSION_NAME);
    }
    VkPhysicalDeviceFeatures features{};
    VkPhysicalDeviceBufferDeviceAddressFeatures buffer_address{};
    VkPhysicalDeviceAccelerationStructureFeaturesKHR acceleration{};
    VkPhysicalDeviceRayTracingPipelineFeaturesKHR pipeline{};
    VkPhysicalDeviceFeatures2 features2{};
    buffer_address.sType =
        VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_BUFFER_DEVICE_ADDRESS_FEATURES;
    acceleration.sType =
        VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_ACCELERATION_STRUCTURE_FEATURES_KHR;
    pipeline.sType =
        VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_RAY_TRACING_PIPELINE_FEATURES_KHR;
    features2.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_FEATURES_2;

    if (rt.supported) {
        extensions.push_back(VK_KHR_ACCELERATION_STRUCTURE_EXTENSION_NAME);
        extensions.push_back(VK_KHR_RAY_TRACING_PIPELINE_EXTENSION_NAME);
        extensions.push_back(VK_KHR_DEFERRED_HOST_OPERATIONS_EXTENSION_NAME);
        extensions.push_back(VK_KHR_BUFFER_DEVICE_ADDRESS_EXTENSION_NAME);
        if (rt.has_spirv_1_4) {
            extensions.push_back(VK_KHR_SPIRV_1_4_EXTENSION_NAME);
        }
        buffer_address.bufferDeviceAddress = VK_TRUE;
        acceleration.accelerationStructure = VK_TRUE;
        pipeline.rayTracingPipeline = VK_TRUE;
        buffer_address.pNext = &acceleration;
        acceleration.pNext = &pipeline;
        features2.pNext = &buffer_address;
    }

    VkDeviceCreateInfo info{};
    info.sType = VK_STRUCTURE_TYPE_DEVICE_CREATE_INFO;
    info.pNext = rt.supported ? &features2 : nullptr;
    info.queueCreateInfoCount = 1;
    info.pQueueCreateInfos = &queue_info;
    info.enabledExtensionCount = static_cast<uint32_t>(extensions.size());
    info.ppEnabledExtensionNames = extensions.data();
    info.pEnabledFeatures = rt.supported ? nullptr : &features;

    if (vkCreateDevice(physical_device_, &info, nullptr, &device_) !=
        VK_SUCCESS) {
        error = "vkCreateDevice failed";
        return false;
    }
    vkGetDeviceQueue(device_, queue_family_, 0, &graphics_queue_);
    ray_tracing_enabled_ =
        rt.supported && loadRayTracingFunctions(instance_, device_,
                                                ray_tracing_functions_);
    return true;
}

bool VulkanContext::find_queue_family(VkPhysicalDevice device, uint32_t& family,
                                      bool require_presentation)
{
    uint32_t count = 0;
    vkGetPhysicalDeviceQueueFamilyProperties(device, &count, nullptr);
    if (count == 0) {
        return false;
    }
    std::vector<VkQueueFamilyProperties> families(count);
    vkGetPhysicalDeviceQueueFamilyProperties(device, &count, families.data());

    for (uint32_t index = 0; index < count; ++index) {
        if ((families[index].queueFlags & VK_QUEUE_GRAPHICS_BIT) == 0) {
            continue;
        }
        if (!require_presentation) {
            family = index;
            return true;
        }
        VkBool32 present = VK_FALSE;
        if (surface_ != VK_NULL_HANDLE &&
            vkGetPhysicalDeviceSurfaceSupportKHR(device, index, surface_,
                                                 &present) == VK_SUCCESS &&
            present == VK_TRUE) {
            family = index;
            return true;
        }
    }
    return false;
}

} // namespace tenon
