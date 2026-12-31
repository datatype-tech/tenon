#ifndef TENON_NGX_LIVE_H
#define TENON_NGX_LIVE_H
#include <stddef.h>
#include <vulkan/vulkan_core.h>
#include "../dlss_plan.h"
#include "planes.h"

/** Public C boundary for the optional desktop module. Never exchange allocations
 * or compiler-specific C++ objects between MSVC, MinGW and the player. */
enum { LIVE_NGX_ABI = 2, LIVE_NGX_EXTENSIONS = 64, LIVE_NGX_RR = 1, LIVE_NGX_FG = 2 };
typedef struct {
    VkInstance instance;
    VkPhysicalDevice gpu;
    VkDevice device;
    PFN_vkGetInstanceProcAddr get_instance;
    PFN_vkGetDeviceProcAddr get_device;
    const wchar_t* directory;
    uint32_t flags;
} LiveDevice;

typedef struct {
    uint32_t count;
    char names[LIVE_NGX_EXTENSIONS][VK_MAX_EXTENSION_NAME_SIZE];
} LiveExtensions;

typedef struct {
    uint32_t preset, model, width, height, output_width, output_height;
    uint32_t dynamic, alpha;
} LiveSettings;

typedef struct {
    VkImage image;
    VkImageView view;
    VkFormat format;
    uint32_t width, height;
} LiveImage;

typedef struct {
    VkCommandBuffer cmd;
    LiveImage images[GUIDE_COUNT], bias;
    uint32_t width, height, reset;
    float jitter_x, jitter_y, milliseconds;
    float view[16], clip[16];
    float near_depth, far_depth;
} LiveFrame;

/** Color inputs and output use full display resolution. Motion and depth remain
 * in the matching real frame, including the current dynamic input rectangle. */
typedef struct {
    LiveImage backbuffer, hudless, alpha, output;
    uint64_t serial;
    uint32_t index, count, reset;
} LiveInterpolation;

/** A player holds one session on its render thread. All methods that return a status
 * use zero for success. The device and image handles always belong to the player. */
typedef struct {
    uint32_t (*extensions)(const LiveDevice*, LiveExtensions*);
    uint32_t (*connect)(const LiveDevice*);
    uint32_t (*range)(const LiveSettings*, DlssRange*);
    uint32_t (*create)(const LiveSettings*, VkCommandBuffer);
    uint32_t (*evaluate)(LiveFrame*);
    void (*release)(void);
    void (*disconnect)(void);
    uint32_t (*generation_limit)(void);
    uint32_t (*generate)(const LiveFrame*, const LiveInterpolation*);
} LiveApi;

typedef const LiveApi* (*QueryLiveApi)(uint32_t version, size_t bytes);

/** Accept a module only when it implements the complete negotiated ABI. */
static inline int live_api_complete(const LiveApi* api) {
    return api && api->extensions && api->connect && api->range && api->create && api->evaluate &&
           api->release && api->disconnect && api->generation_limit && api->generate;
}
#endif
