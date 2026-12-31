#ifndef TENON_LIVE_VULKAN_H
#define TENON_LIVE_VULKAN_H
#include "context.h"
#include "neural.h"
#include "../../native/render/ngx/live.h"
#include "../../native/render/dlss_resolution.h"

enum { BIAS_PLANE = GUIDE_COUNT, LIVE_PLANES, SAMPLED_DEPTH = LIVE_PLANES, LIVE_STATUS };

typedef struct {
    void* library;
    const LiveApi* api;
    LiveDevice host;
    LiveExtensions extensions;
    LiveSettings settings;
    LiveFrame frame;
    VkDeviceMemory memory[LIVE_PLANES];
    VkDescriptorSetLayout images;
    VkPipelineLayout layout;
    VkPipeline trace, resolve;
    VkDescriptorPool pool;
    VkDescriptorSet set;
    Storage status;
    DlssResolution resolution;
    bool first, connected, ready;
    double previous, begin;
    uint32_t sample;
} Live;
extern Live live;

/** Check for the exported module beside this executable without loading it. */
bool live_present(void);
bool live_check(uint32_t result, const char* operation);
bool live_load(PFN_vkGetInstanceProcAddr lookup);
bool live_query(VkPhysicalDevice gpu, LiveExtensions* out);
bool live_extensions(uint32_t* count, const char** names);
bool live_start(void);
void live_stop(void);
bool live_resize(void);
bool live_rebuild(void);
bool live_record(const PortPacket* packet);
bool live_complete(void);
bool live_allocate(LiveImage* dst, VkDeviceMemory* memory, VkFormat format, unsigned w, unsigned h,
                   bool storage);
void live_free_image(LiveImage* image, VkDeviceMemory* memory);
bool live_generation_init(void);
void live_generation_end(void);
void live_background(const uint32_t* data, unsigned pitch);
bool live_interpolate(bool paused);
bool live_planes(void);
void live_free_planes(void);
bool live_programs(void);
bool live_descriptors(void);
void live_transition(bool initial, bool output);
void live_reset(void);
#endif
