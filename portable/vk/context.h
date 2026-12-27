#ifndef TENON_PLAYER_VULKAN_H
#define TENON_PLAYER_VULKAN_H
#define VK_NO_PROTOTYPES
#include <vulkan/vulkan_core.h>
#include "gpu.h"
#include "desktop.h"
#include <stdio.h>

#define INSTANCE_OPS(X)                                                                            \
    X(DestroyInstance)                                                                             \
    X(EnumeratePhysicalDevices) X(GetPhysicalDeviceProperties)                                     \
        X(GetPhysicalDeviceMemoryProperties) X(GetPhysicalDeviceQueueFamilyProperties)             \
            X(CreateDevice) X(GetDeviceProcAddr)
#define DEVICE_OPS(X)                                                                              \
    X(DestroyDevice)                                                                               \
    X(DeviceWaitIdle) X(GetDeviceQueue) X(QueueSubmit) X(CreateBuffer) X(DestroyBuffer)            \
        X(GetBufferMemoryRequirements) X(AllocateMemory) X(FreeMemory) X(BindBufferMemory)         \
            X(MapMemory) X(UnmapMemory) X(CreateDescriptorSetLayout) X(DestroyDescriptorSetLayout) \
                X(CreateDescriptorPool) X(DestroyDescriptorPool) X(AllocateDescriptorSets)         \
                    X(UpdateDescriptorSets) X(CreatePipelineLayout) X(DestroyPipelineLayout)       \
                        X(CreateShaderModule) X(DestroyShaderModule) X(CreateComputePipelines)     \
                            X(DestroyPipeline) X(CreateCommandPool) X(DestroyCommandPool)          \
                                X(AllocateCommandBuffers) X(ResetCommandPool)                      \
                                    X(BeginCommandBuffer) X(EndCommandBuffer) X(CmdCopyBuffer)     \
                                        X(CmdPipelineBarrier) X(CmdBindPipeline)                   \
                                            X(CmdBindDescriptorSets) X(CmdDispatch) X(CreateFence) \
                                                X(DestroyFence) X(ResetFences) X(WaitForFences)
#define DECLARE_OP(name) PFN_vk##name name;

typedef struct {
    VkBuffer object;
    VkDeviceMemory memory;
    uint32_t size;
    void* mapped;
} Storage;

typedef struct {
    INSTANCE_OPS(DECLARE_OP)
    DEVICE_OPS(DECLARE_OP)
    void* library;
    VkInstance instance;
    VkPhysicalDevice gpu;
    VkPhysicalDeviceMemoryProperties memory;
    uint32_t family, max_range;
    VkDevice device;
    VkQueue queue;
    VkCommandPool commands;
    VkCommandBuffer cmd;
    VkFence done;
    VkDescriptorPool pool;
    VkDescriptorSetLayout bindings;
    VkDescriptorSet set;
    VkPipelineLayout layout;
    VkPipeline pipeline[3];
    Storage io[GPU_BUFFERS], upload[6];
    uint32_t geometry, atlas, texels;
    uint32_t* packed;
    size_t capacity;
    bool strict;
} Compute;
extern Compute vk;
bool compute_programs(void);
bool compute_buffers(const PortPacket* data);
void compute_free_buffers(void);
#endif
