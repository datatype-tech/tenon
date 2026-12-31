#ifndef TENON_VULKAN_DISPLAY_H
#define TENON_VULKAN_DISPLAY_H
#include "reconstruction.h"
#include "../layers.h"

typedef struct {
    float gain;
    uint32_t tone;
} ToneSettings;

typedef struct {
    VkPipeline pipeline;
    VkPipelineLayout layout;
    VkDescriptorPool pool;
    VkDescriptorSetLayout bindings;
    VkDescriptorSet set;
} ScreenKernel;

typedef struct ToneMap {
    ScreenKernel kernel;
    HudQueue layers;
    struct HudPipeline* hud;
    Surface rgba;
    Buffer status;
    bool ready, rgba_read, linear_read;
} ToneMap;

#ifdef __cplusplus
extern "C" {
#endif

bool screen_kernel_create(Gpu* g, ScreenKernel* k, bool hud);
void screen_kernel_destroy(VkDevice device, ScreenKernel* k);
void screen_kernel_attach(VkDevice device, ScreenKernel* k, Surface* input, Surface* output,
                          Buffer* data, Buffer* mask);
void hud_destroy(Gpu* g, ToneMap* t);
Surface* hud_result(ToneMap* t);
bool hud_stage(Gpu* g, ToneMap* t, bool alpha);
void hud_encode(Gpu* g, ToneMap* t);
bool hud_alpha(Gpu* g, ToneMap* t, Surface* alpha);

/** Allocate once per output size. The input descriptor points at the NGX output. */
bool display_pipeline(Gpu* g, Reconstruction* r);
void display_destroy(Gpu* g, Reconstruction* r);
bool display_encode(Gpu* g, Reconstruction* r, Frame* f);
bool display_matches(const Frame* f, double exposure, int tone);
bool display_read_rgb(const Frame* f);
const Vec4* display_linear(const Frame* f);
/** Borrow the read-only display image until present_sampled returns it to transfer layout. */
Surface* display_sampled(Gpu* g, VkExtent3D extent);

#ifdef __cplusplus
}
#endif
#endif
