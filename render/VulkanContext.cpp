#include "render/VulkanContext.h"

#include <SDL3/SDL_error.h>
#include <SDL3/SDL_vulkan.h>

#include <cstdio>
#include <cstring>
#include <vector>

#include "platform/WindowHost.h"

namespace tenon {
namespace {

constexpr const char* kValidationLayer = "VK_LAYER_KHRONOS_validation";

VKAPI_ATTR VkBool32 VKAPI_CALL debug_callback(
    VkDebugUtilsMessageSeverityFlagBitsEXT severity,
    VkDebugUtilsMessageTypeFlagsEXT /*types*/,
    const VkDebugUtilsMessengerCallbackDataEXT* data, void* /*user*/)
{
    if (severity >= VK_DEBUG_UTILS_MESSAGE_SEVERITY_WARNING_BIT_EXT) {
        std::fprintf(stderr, "[tenon/vulkan] %s\n",
                     data != nullptr ? data->pMessage : "(null message)");
    }
    return VK_FALSE;
}

bool has_validation_layer()
{
    uint32_t count = 0;
    if (vkEnumerateInstanceLayerProperties(&count, nullptr) != VK_SUCCESS) {
        return false;
    }
    std::vector<VkLayerProperties> layers(count);
    if (count > 0 &&
        vkEnumerateInstanceLayerProperties(&count, layers.data()) != VK_SUCCESS) {
        return false;
    }
    for (const VkLayerProperties& layer : layers) {
        if (std::strcmp(layer.layerName, kValidationLayer) == 0) {
            return true;
        }
    }
    return false;
}

} // namespace

bool VulkanContext::initialize(TenonWindow* window, bool enable_validation,
                               std::string& error)
{
    if (window == nullptr) {
        error = "null window";
        return false;
    }
    if (!create_instance(enable_validation, true, error)) {
        shutdown();
        return false;
    }
    if (!create_surface(window, error)) {
        shutdown();
        return false;
    }
    if (!pick_physical_device(error)) {
        shutdown();
        return false;
    }
    if (!create_device(error)) {
        shutdown();
        return false;
    }
    return true;
}

bool VulkanContext::initializeHeadless(bool enable_validation,
                                      std::string& error)
{
    surface_required_ = false;
    if (!create_instance(enable_validation, false, error) ||
        !pick_physical_device(error) || !create_device(error)) {
        shutdown();
        return false;
    }
    if (!rayTracingEnabled()) {
        error = "headless Vulkan device lacks required ray tracing features";
        shutdown();
        return false;
    }
    return true;
}

void VulkanContext::shutdown() noexcept
{
    if (device_ != VK_NULL_HANDLE) {
        vkDestroyDevice(device_, nullptr);
        device_ = VK_NULL_HANDLE;
        graphics_queue_ = VK_NULL_HANDLE;
    }
    if (surface_ != VK_NULL_HANDLE && instance_ != VK_NULL_HANDLE) {
        vkDestroySurfaceKHR(instance_, surface_, nullptr);
        surface_ = VK_NULL_HANDLE;
    }
    destroy_debug_messenger();
    if (instance_ != VK_NULL_HANDLE) {
        vkDestroyInstance(instance_, nullptr);
        instance_ = VK_NULL_HANDLE;
    }
    physical_device_ = VK_NULL_HANDLE;
    ray_tracing_functions_ = {};
    ray_tracing_supported_ = false;
    ray_tracing_enabled_ = false;
    surface_required_ = true;
    validation_enabled_ = false;
}

bool VulkanContext::create_instance(bool enable_validation,
                                     bool require_surface, std::string& error)
{
    std::vector<const char*> extensions;
    if (require_surface) {
        uint32_t sdl_extension_count = 0;
        const char* const* sdl_extensions =
            SDL_Vulkan_GetInstanceExtensions(&sdl_extension_count);
        if (sdl_extensions == nullptr) {
            error = SDL_GetError();
            return false;
        }
        extensions.assign(sdl_extensions,
                          sdl_extensions + sdl_extension_count);
    }
    std::vector<const char*> layers;

    if (enable_validation) {
        if (!has_validation_layer()) {
            error = "VK_LAYER_KHRONOS_validation is not installed";
            return false;
        }
        layers.push_back(kValidationLayer);
        extensions.push_back(VK_EXT_DEBUG_UTILS_EXTENSION_NAME);
        validation_enabled_ = true;
    }

    VkApplicationInfo app{};
    app.sType = VK_STRUCTURE_TYPE_APPLICATION_INFO;
    app.pApplicationName = "Tenon";
    app.applicationVersion = VK_MAKE_API_VERSION(0, 0, 1, 0);
    app.pEngineName = "Tenon Engine";
    app.engineVersion = VK_MAKE_API_VERSION(0, 0, 1, 0);
    app.apiVersion = VK_API_VERSION_1_2;

    VkInstanceCreateInfo info{};
    info.sType = VK_STRUCTURE_TYPE_INSTANCE_CREATE_INFO;
    info.pApplicationInfo = &app;
    info.enabledExtensionCount = static_cast<uint32_t>(extensions.size());
    info.ppEnabledExtensionNames = extensions.data();
    info.enabledLayerCount = static_cast<uint32_t>(layers.size());
    info.ppEnabledLayerNames = layers.data();

    VkResult result = vkCreateInstance(&info, nullptr, &instance_);
    if (result != VK_SUCCESS) {
        error = "vkCreateInstance failed";
        return false;
    }

    if (validation_enabled_ && !setup_debug_messenger(error)) {
        return false;
    }
    return true;
}

bool VulkanContext::create_surface(TenonWindow* window, std::string& error)
{
    if (window == nullptr || !window->backend) {
        error = "window has no native backend";
        return false;
    }
    SDL_Window* sdl_window =
        static_cast<SDL_Window*>(window->backend->native_handle());
    if (!SDL_Vulkan_CreateSurface(sdl_window, instance_, nullptr, &surface_)) {
        error = SDL_GetError();
        return false;
    }
    return true;
}

bool VulkanContext::setup_debug_messenger(std::string& error)
{
    auto create = reinterpret_cast<PFN_vkCreateDebugUtilsMessengerEXT>(
        vkGetInstanceProcAddr(instance_, "vkCreateDebugUtilsMessengerEXT"));
    if (create == nullptr) {
        error = "vkCreateDebugUtilsMessengerEXT is unavailable";
        return false;
    }

    VkDebugUtilsMessengerCreateInfoEXT info{};
    info.sType = VK_STRUCTURE_TYPE_DEBUG_UTILS_MESSENGER_CREATE_INFO_EXT;
    info.messageSeverity = VK_DEBUG_UTILS_MESSAGE_SEVERITY_WARNING_BIT_EXT |
                           VK_DEBUG_UTILS_MESSAGE_SEVERITY_ERROR_BIT_EXT;
    info.messageType = VK_DEBUG_UTILS_MESSAGE_TYPE_GENERAL_BIT_EXT |
                       VK_DEBUG_UTILS_MESSAGE_TYPE_VALIDATION_BIT_EXT |
                       VK_DEBUG_UTILS_MESSAGE_TYPE_PERFORMANCE_BIT_EXT;
    info.pfnUserCallback = debug_callback;

    if (create(instance_, &info, nullptr, &debug_messenger_) != VK_SUCCESS) {
        error = "failed to create debug messenger";
        return false;
    }
    return true;
}

void VulkanContext::destroy_debug_messenger() noexcept
{
    if (debug_messenger_ == VK_NULL_HANDLE || instance_ == VK_NULL_HANDLE) {
        return;
    }
    auto destroy = reinterpret_cast<PFN_vkDestroyDebugUtilsMessengerEXT>(
        vkGetInstanceProcAddr(instance_, "vkDestroyDebugUtilsMessengerEXT"));
    if (destroy != nullptr) {
        destroy(instance_, debug_messenger_, nullptr);
    }
    debug_messenger_ = VK_NULL_HANDLE;
}

} // namespace tenon
