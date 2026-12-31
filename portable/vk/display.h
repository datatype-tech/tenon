#ifndef TENON_PLAYER_DISPLAY_H
#define TENON_PLAYER_DISPLAY_H
#include "context.h"
#include "neural.h"
#include "../../native/render/vulkan/timing.h"
#include "../../native/render/vulkan/pacing.h"
#include "../../native/render/ngx/live.h"

#define PORT_SURFACE_API(X)                                                                        \
    X(DestroySurfaceKHR)                                                                           \
    X(GetPhysicalDeviceSurfaceSupportKHR)                                                          \
    X(GetPhysicalDeviceFeatures2) X(GetPhysicalDeviceSurfaceCapabilitiesKHR)                       \
        X(GetPhysicalDeviceSurfaceFormatsKHR)
#define PORT_CHAIN_API(X)                                                                          \
    X(CreateSwapchainKHR)                                                                          \
    X(DestroySwapchainKHR)                                                                         \
    X(GetSwapchainImagesKHR) X(AcquireNextImageKHR) X(QueuePresentKHR) X(CreateSemaphore)          \
        X(DestroySemaphore) X(CmdBlitImage) X(CmdClearColorImage)
#define PORT_LATENCY_API(X)                                                                        \
    X(SetLatencySleepModeNV) X(LatencySleepNV) X(SetLatencyMarkerNV) X(GetLatencyTimingsNV)

typedef struct {
    VkSwapchainKHR handle;
    VkExtent2D extent;
    VkImage* images;
    VkSemaphore acquired, *ready;
    unsigned count;
    bool stale;
} DisplayChain;

typedef struct {
    PORT_SURFACE_API(DECLARE_OP)
    PORT_CHAIN_API(DECLARE_OP)
    PORT_LATENCY_API(DECLARE_OP)
    PFN_vkWaitSemaphores wait;
    VkSurfaceKHR surface;
    DisplayChain chain;
    LiveImage input;
    const LiveImage* retained;
    bool delivered, frame_due, supports_timing;
    Pacing pacing;
    Storage staging;
    VkDeviceMemory memory;
    unsigned revision, boost;
    VkSemaphore clock;
    uint64_t frame, reported;
    bool simulation, rendering;
} DisplayDriver;
extern DisplayDriver display;

bool display_requirements(const char** names, uint32_t* count);
bool display_surface(PFN_vkGetInstanceProcAddr lookup);
bool display_family(VkPhysicalDevice gpu, unsigned family);
VkResult display_device(VkDeviceCreateInfo* info, const char** names);
bool display_attach(void);
void display_close(void);
bool display_resize(void);
void display_discard(void);
bool display_input(void);
void display_render(void);
bool display_latency(void);
void display_reset_markers(void);
void display_marker(bool begin);
void display_report(FILE* out);
bool display_pixels(void);
bool display_blit(const LiveImage* source, VkImageLayout layout, bool real);
bool display_submit(uint32_t index, PresentKind kind);
#endif
