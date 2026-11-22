#pragma once

#include <cstdint>
#include <string>

#include <vulkan/vulkan.h>

#include "render/VulkanRayTracingFunctions.h"

struct TenonWindow;

namespace tenon {

// Owns the Vulkan instance, surface, physical device, logical device and the
// graphics queue. It deliberately does not own a swapchain or window.
class VulkanContext {
public:
    bool initialize(TenonWindow* window, bool enable_validation,
                    std::string& error);
    bool initializeHeadless(bool enable_validation, std::string& error);
    void shutdown() noexcept;

    VkInstance instance() const noexcept { return instance_; }
    VkSurfaceKHR surface() const noexcept { return surface_; }
    VkPhysicalDevice physical_device() const noexcept { return physical_device_; }
    VkDevice device() const noexcept { return device_; }
    VkQueue graphics_queue() const noexcept { return graphics_queue_; }
    uint32_t queue_family() const noexcept { return queue_family_; }
    const VkPhysicalDeviceProperties& properties() const noexcept
    {
        return properties_;
    }
    bool rayTracingSupported() const noexcept
    {
        return ray_tracing_supported_;
    }
    bool rayTracingEnabled() const noexcept { return ray_tracing_enabled_; }
    const VkPhysicalDeviceRayTracingPipelinePropertiesKHR&
    rayTracingProperties() const noexcept
    {
        return ray_tracing_properties_;
    }
    const VkPhysicalDeviceAccelerationStructurePropertiesKHR&
    accelerationStructureProperties() const noexcept
    {
        return acceleration_structure_properties_;
    }
    const RayTracingFunctions& rayTracingFunctions() const noexcept
    {
        return ray_tracing_functions_;
    }

private:
    bool create_instance(bool enable_validation, bool require_surface,
                         std::string& error);
    bool create_surface(TenonWindow* window, std::string& error);
    bool pick_physical_device(std::string& error);
    bool create_device(std::string& error);
    bool find_queue_family(VkPhysicalDevice device, uint32_t& family,
                           bool require_presentation);
    bool setup_debug_messenger(std::string& error);
    void destroy_debug_messenger() noexcept;

    VkInstance instance_ = VK_NULL_HANDLE;
    VkDebugUtilsMessengerEXT debug_messenger_ = VK_NULL_HANDLE;
    VkSurfaceKHR surface_ = VK_NULL_HANDLE;
    VkPhysicalDevice physical_device_ = VK_NULL_HANDLE;
    VkDevice device_ = VK_NULL_HANDLE;
    VkQueue graphics_queue_ = VK_NULL_HANDLE;
    uint32_t queue_family_ = 0;
    VkPhysicalDeviceProperties properties_{};
    VkPhysicalDeviceRayTracingPipelinePropertiesKHR ray_tracing_properties_{};
    VkPhysicalDeviceAccelerationStructurePropertiesKHR
        acceleration_structure_properties_{};
    RayTracingFunctions ray_tracing_functions_{};
    bool surface_required_ = true;
    bool ray_tracing_supported_ = false;
    bool ray_tracing_enabled_ = false;
    bool validation_enabled_ = false;
};

} // namespace tenon
