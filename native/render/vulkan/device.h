#ifndef TENON_DEVICE_H
#define TENON_DEVICE_H
#include <vulkan/vulkan.h>
#include <stdbool.h>
#include <stdio.h>

#define RT_FUNCTIONS(F)                                                                            \
    F(vkCreateAccelerationStructureKHR)                                                            \
    F(vkDestroyAccelerationStructureKHR)                                                           \
    F(vkGetAccelerationStructureBuildSizesKHR)                                                     \
    F(vkCmdBuildAccelerationStructuresKHR)                                                         \
    F(vkGetAccelerationStructureDeviceAddressKHR)                                                  \
    F(vkCreateRayTracingPipelinesKHR)                                                              \
    F(vkGetRayTracingShaderGroupHandlesKHR)                                                        \
    F(vkCmdTraceRaysKHR)

typedef struct {
    bool compute, dlss;
    VkInstance instance;
    VkPhysicalDevice gpu;
    VkDevice device;
    VkQueue queue;
    uint32_t family;
    VkPhysicalDeviceProperties properties;
    VkPhysicalDeviceMemoryProperties memory;
    VkPhysicalDeviceRayTracingPipelinePropertiesKHR rt;
    VkPhysicalDeviceAccelerationStructurePropertiesKHR accel;
#define MEMBER(name) PFN_##name name;
    RT_FUNCTIONS(MEMBER)
#undef MEMBER
} Device;

/* -1 selects the first compatible device, preferring a physical GPU.
 * Returns 1 on success, 0 for no matching device and -1 for API failure. */
int bind_ray_tracing(Device* out, VkPhysicalDevice gpu);
int bind_compute(Device* out, VkPhysicalDevice gpu);
int rt_device_open(Device* out, int index, bool require_gpu, bool compute, bool dlss);
enum { MAX_REQUIRED_EXTENSIONS = 64 };
bool ngx_extensions(VkInstance instance, VkPhysicalDevice gpu, const char** names, uint32_t* count);
void rt_device_close(Device* d);

static inline bool vk_ok(VkResult status, const char* call) {
    if (status == VK_SUCCESS)
        return true;
    fprintf(stderr, "Tenon Vulkan: %s returned %d\n", call, status);
    return false;
}
#define VK_OK(call) vk_ok((call), #call)

#endif
