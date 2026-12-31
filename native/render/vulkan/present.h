#ifndef TENON_VULKAN_PRESENT_H
#define TENON_VULKAN_PRESENT_H
#include "reconstruction.h"
#ifdef __cplusplus
extern "C" {
#endif

struct SDL_Window;

/** The single SDL window is owned by the main thread. Only the first display device binds it. */
void present_prepare(struct SDL_Window* window, unsigned width, unsigned height, unsigned latency);
void present_close(void);
bool present_requested(void);
unsigned present_refresh(void);
bool present_enabled(const Gpu* g);
bool present_attach(Gpu* g);
void present_detach(Gpu* g);

bool present_extensions(const char** names, uint32_t* count);
bool present_surface(Device* d);
void present_release_surface(Device* d);
bool present_family(const Device* d, VkPhysicalDevice gpu, uint32_t family);
int present_device(Device* d, VkPhysicalDevice gpu, VkDeviceCreateInfo* info, const char** names);

void latency_attribute(Gpu* g, VkSubmitInfo* submit, VkLatencySubmissionPresentIdNV* id);
void present_timings(Gpu* g, FILE* out, uint64_t* last, int frame);
bool present_input(void);
void present_render(Gpu* g);
int present_device_frame(const Frame* f, double exposure, int tone);
bool present_pixels(const uint8_t* rgb, bool redraw);
/** Finish one NGX submission and blit its output without any host readback. */
bool present_sampled(Gpu* g, Surface* image);
bool present_generated(Gpu* g, Surface* image, bool display);
#ifdef __cplusplus
}
#endif
#endif
