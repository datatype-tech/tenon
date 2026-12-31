#ifndef TENON_PLAYER_VULKAN_H
#define TENON_PLAYER_VULKAN_H
#define VK_NO_PROTOTYPES
#include <vulkan/vulkan_core.h>
#include "gpu.h"
#include "pipeline_cache.h"
#include "desktop.h"
#include <stdio.h>

#define INSTANCE_OPS(X)                                                                            \
    X(DestroyInstance)                                                                             \
    X(GetPhysicalDeviceFeatures)                                                                   \
    X(GetPhysicalDeviceFormatProperties) X(EnumerateDeviceExtensionProperties)                     \
        X(GetPhysicalDeviceMemoryProperties2) X(EnumeratePhysicalDevices)                          \
            X(GetPhysicalDeviceProperties) X(GetPhysicalDeviceMemoryProperties)                    \
                X(GetPhysicalDeviceQueueFamilyProperties) X(CreateDevice) X(GetDeviceProcAddr)
#define DEVICE_OPS(X)                                                                              \
    X(CmdCopyBufferToImage)                                                                        \
    X(CmdCopyImageToBuffer) X(CreateImage) X(DestroyImage) X(GetImageMemoryRequirements)           \
        X(BindImageMemory) X(CreateImageView) X(DestroyImageView) X(CreatePipelineCache) X(        \
            DestroyPipelineCache) X(GetPipelineCacheData) X(DestroyDevice) X(DeviceWaitIdle)       \
            X(GetDeviceQueue) X(QueueSubmit) X(CreateBuffer) X(DestroyBuffer) X(                   \
                GetBufferMemoryRequirements) X(AllocateMemory) X(FreeMemory) X(BindBufferMemory)   \
                X(MapMemory) X(UnmapMemory) X(CreateDescriptorSetLayout)                           \
                    X(DestroyDescriptorSetLayout) X(CreateDescriptorPool) X(DestroyDescriptorPool) \
                        X(AllocateDescriptorSets) X(UpdateDescriptorSets) X(CreatePipelineLayout)  \
                            X(DestroyPipelineLayout) X(CreateShaderModule) X(DestroyShaderModule)  \
                                X(CreateComputePipelines) X(DestroyPipeline) X(CreateCommandPool)  \
                                    X(DestroyCommandPool) X(AllocateCommandBuffers)                \
                                        X(ResetCommandPool) X(BeginCommandBuffer)                  \
                                            X(EndCommandBuffer) X(CmdCopyBuffer)                   \
                                                X(CmdPipelineBarrier) X(CmdBindPipeline)           \
                                                    X(CmdBindDescriptorSets) X(CmdDispatch)        \
                                                        X(CreateFence) X(DestroyFence)             \
                                                            X(ResetFences) X(WaitForFences)
#define TIMING_OPS(X)                                                                              \
    X(CreateQueryPool)                                                                             \
    X(DestroyQueryPool) X(CmdResetQueryPool) X(CmdWriteTimestamp) X(GetQueryPoolResults)
#define DECLARE_OP(name) PFN_vk##name name;

typedef struct {
    VkBuffer object;
    VkDeviceMemory memory;
    uint32_t size, idle, heap;
    void* mapped;
} Storage;

enum { EXPOSE = 4, CONDITION, REFINE, DEVELOP, PROGRAMS };

typedef struct {
    INSTANCE_OPS(DECLARE_OP)
    DEVICE_OPS(DECLARE_OP)
    TIMING_OPS(DECLARE_OP)
    PipelineCache cache;
    VkQueryPool timer;
    uint32_t valid_bits, measured, labels[3];
    float ns_per_tick;
    bool timing;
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
    VkDescriptorSetLayout bindings[2];
    VkDescriptorSet set[2];
    VkPipelineLayout layout[2];
    VkPipeline pipeline[PROGRAMS];
    int image_width, image_height;
    Storage io[GPU_BUFFERS + 1], upload[6], retired;
    uint32_t geometry, atlas, texels;
    uint32_t* packed;
    size_t capacity;
    bool strict, heap_feedback;
} Compute;
extern Compute vk;
bool compute_choose(void);
bool compute_programs(void);
bool compute_lenses(void);
bool compute_debug_views(void);
bool compute_record(void);
bool compute_submit(void);
void compute_sync(VkPipelineStageFlags src, VkAccessFlags before, VkPipelineStageFlags dst,
                  VkAccessFlags after);
bool storage_create(Storage* s, uint32_t size, VkBufferUsageFlags usage, bool local);
void storage_bind(unsigned i, const Storage* s);
bool compute_buffers(const PortPacket* data);
void compute_free_buffers(void);
void storage_release(Storage* s);
bool storage_resize(int i, uint32_t n, bool reset);
bool storage_allocate(int i, uint32_t n);
void storage_upload(int i, const void* src, uint32_t offset, uint32_t length);
void compute_clock_begin(void);
void compute_clock_stamp(unsigned stage, bool end);
void compute_clock_read(void);
#endif
