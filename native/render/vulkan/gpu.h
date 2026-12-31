#ifndef TENON_GPU_H
#define TENON_GPU_H

#include "../scene.h"
#include "device.h"
#include "profile.h"
#include "../../../portable/vk/pipeline_cache.h"

typedef struct {
    VkBuffer buffer;
    VkDeviceMemory memory;
    VkDeviceSize size;
    VkDeviceAddress address;
    uint32_t heap;
    void* mapped;
    bool coherent, cached;
    uint8_t* mirror;
    size_t valid, written;
} Buffer;

typedef struct {
    VkAccelerationStructureKHR handle;
    Buffer storage;
    VkDeviceAddress reference;
    uint32_t mutable_count, refits;
} Acceleration;

typedef struct {
    uint32_t instances, built, reused, built_faces, reused_faces, evicted;
    uint64_t inactive;
    bool same, refit;
} GeometryStats;

struct Gpu {
    Device d;
    PipelineCache cache;
    GpuProfile profile;
    bool heap_feedback;
    uint32_t texel_revision, texel_copied;
    struct Ngx* ngx;
    struct Reconstruction* guides;
    VkCommandPool pool;
    VkCommandBuffer cmd;
    VkDescriptorSetLayout layout;
    VkPipelineLayout pipeline_layout;
    VkDescriptorPool descriptors;
    VkDescriptorSet set;
    VkPipeline pipeline, filter;
    VkStridedDeviceAddressRegionKHR regions[4];
    Buffer nodes;
    Buffer sbt, scene, vertices, instance, pixels, filtered, texels;
    Acceleration blas, tlas;
    struct GeometryCache* geometry;
    GeometryStats stats;
    unsigned all_changed, single_frames;
};

bool ngx_open(Gpu* g);
void ngx_close(Gpu* g);
bool buffer_create(Device* d, Buffer* b, VkDeviceSize size, VkBufferUsageFlags usage, bool host);
void buffer_free(Device* d, Buffer* b);
bool buffer_sync(Device* d, Buffer* b, bool reading);
bool buffer_texels(Gpu* g, const Frame* frame);
bool buffer_bindings(Gpu* g, const Frame* frame);
bool buffer_changed(Device* d, Buffer* b, const void* data, size_t size, size_t block);
bool buffer_vertices(Device* d, Buffer* b, const Vertex* data, size_t size);
bool commands_begin(Gpu* g);
bool commands_submit(Gpu* g);
bool upload_compute(Gpu* g, const Frame* frame);
bool acceleration_build(Gpu* g, const Frame* frame);
void acceleration_reused(Gpu* g, const Frame* frame);
void acceleration_free(Gpu* g);
bool layouts(Gpu* g);
bool pipeline_create(Gpu* g);
void pipeline_destroy(Gpu* g);
void descriptors_update(Gpu* g);
static inline VkDeviceSize align_up(VkDeviceSize size, VkDeviceSize alignment) {
    return (size + alignment - 1) & ~(alignment - 1);
}

#endif
