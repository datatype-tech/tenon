#ifndef TENON_PRESENT_INTERNAL_H
#define TENON_PRESENT_INTERNAL_H
#include "present.h"
#include "pacing.h"
#include <SDL3/SDL_video.h>

typedef struct {
    VkSemaphore clock;
    PFN_vkLatencySleepNV sleep;
    PFN_vkSetLatencyMarkerNV mark;
    PFN_vkSetLatencySleepModeNV mode;
    PFN_vkGetLatencyTimingsNV query;
    uint64_t frame, logged;
    bool simulation, rendering;
} Latency;

typedef struct {
    VkSwapchainKHR chain;
    VkImage* images;
    VkSemaphore *ready, acquired;
    VkFence submitted;
    uint32_t count;
    VkExtent2D extent;
    bool stale;
} Swapchain;

typedef struct {
    SDL_Window* window;
    unsigned width, height, latency;
    Gpu* gpu;
    Swapchain swap;
    Latency timing;
    Pacing pacing;
    Surface upload;
} Presentation;

extern Presentation display_window;
void swapchain_free(Presentation* p);
bool swapchain_size(Presentation* p);
bool swapchain_blit(Presentation* p, Surface* image, PresentKind kind);
bool latency_init(Presentation* p);
bool latency_chain(Presentation* p);
void latency_present(Presentation* p, bool start);
#endif
