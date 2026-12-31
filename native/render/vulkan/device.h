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
    bool compute, statistics, creation_feedback;
    unsigned dlss;
    struct NgxAdapter* adapter;
    bool windowed;
    unsigned latency, latency_version;
    VkDeviceSize surface_bytes;
    VkSurfaceKHR surface;
    VkInstance instance;
    VkPhysicalDevice gpu;
    VkDevice device;
    VkQueue queue;
    uint32_t family, timestamp_bits;
    VkPhysicalDeviceProperties properties;
    VkPhysicalDeviceMemoryProperties memory;
    VkPhysicalDeviceRayTracingPipelinePropertiesKHR rt;
    VkPhysicalDeviceAccelerationStructurePropertiesKHR accel;
#define MEMBER(name) PFN_##name name;
    RT_FUNCTIONS(MEMBER)
#undef MEMBER
} Device;

/** -1 selects the first compatible device, preferring a physical GPU.
 * Returns 1 on success, 0 for no matching device and -1 for API failure. */
int bind_ray_tracing(Device* out, VkPhysicalDevice gpu);
int bind_compute(Device* out, VkPhysicalDevice gpu);
int rt_device_open(Device* out, int index, bool require_gpu, bool compute, unsigned dlss);
enum { MAX_REQUIRED_EXTENSIONS = 64 };
/** The NGX runtime may reuse discovery buffers across separate feature queries. */
typedef char NgxNames[MAX_REQUIRED_EXTENSIONS][VK_MAX_EXTENSION_NAME_SIZE];
bool ngx_module_available(void);
bool ngx_module_acquire(Device* d);
void ngx_module_unload(Device* d);
bool ngx_extensions(const Device* d, VkPhysicalDevice gpu, const char** names, uint32_t* count,
                    NgxNames storage);
void rt_device_close(Device* d);

static inline bool vk_ok(VkResult status, const char* call) {
    if (status == VK_SUCCESS)
        return true;
    fprintf(stderr, "Tenon Vulkan: %s returned %d\n", call, status);
    return false;
}
#define VK_OK(call) vk_ok((call), #call)

#endif
