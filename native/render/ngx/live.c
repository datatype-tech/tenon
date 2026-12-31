#define VK_NO_PROTOTYPES
#include "live.h"
#include "settings.h"
#include "inputs.h"
#include "generation.h"
#include "discovery.h"
#include "capabilities.h"
#include "memory.h"

#if defined(_WIN32)
#define TENON_EXPORT __declspec(dllexport)
#else
#define TENON_EXPORT __attribute__((visibility("default")))
#endif

/** NGX requires serialized entry points. The player owns exactly one compute queue. */
static VkDevice device;
static NVSDK_NGX_Handle* handle;
static NVSDK_NGX_Parameter *parameters, *capabilities;
static bool rr, generate;
static LiveSettings active;
static NgxRuntime runtime;

static void release(void) {
    live_generation_close();
    if (handle)
        NVSDK_NGX_VULKAN_ReleaseFeature(handle);
    if (parameters)
        NVSDK_NGX_VULKAN_DestroyParameters(parameters);
    handle = NULL;
    parameters = NULL;
    active = (LiveSettings){0};
}

static void disconnect(void) {
    release();
    if (capabilities)
        NVSDK_NGX_VULKAN_DestroyParameters(capabilities);
    if (device)
        NVSDK_NGX_VULKAN_Shutdown1(device);
    live_generation_support(NULL);
    capabilities = NULL;
    device = VK_NULL_HANDLE;
}

static uint32_t connect_device(const LiveDevice* host) {
    if (!host || !host->instance || !host->gpu || !host->device || !host->directory ||
        !host->get_instance || !host->get_device || device ||
        host->flags & ~(LIVE_NGX_RR | LIVE_NGX_FG))
        return 1;
    if (!ngx_runtime(&runtime))
        return 1;
    uint32_t code = status(NVSDK_NGX_VULKAN_Init_with_ProjectID(
        TENON_NGX_ID, NVSDK_NGX_ENGINE_TYPE_CUSTOM, TENON_SDK_VERSION, host->directory,
        host->instance, host->gpu, host->device, host->get_instance, host->get_device,
        ngx_search(&runtime), NVSDK_NGX_Version_API));
    if (code)
        return code;
    device = host->device;
    generate = (host->flags & LIVE_NGX_FG) != 0;
    rr = (host->flags & LIVE_NGX_RR) != 0;
    code = status(NVSDK_NGX_VULKAN_GetCapabilityParameters(&capabilities));
    if (!code)
        code = tenon_require_features(capabilities, rr, generate);
    if (!code && generate)
        code = live_generation_support(capabilities);
    if (code)
        disconnect();
    return code;
}

static uint32_t range(const LiveSettings* cfg, DlssRange* limits) {
    if (!cfg || !limits || !capabilities || !cfg->preset || cfg->preset > 5 ||
        cfg->output_width < 32 || cfg->output_height < 32 || !dlss_hint(rr, cfg->model))
        return 1;
    *limits = (DlssRange){0};
    return status(nv_optimum(capabilities, rr, nv_quality(cfg->preset), cfg->output_width,
                             cfg->output_height, limits));
}

static uint32_t create(const LiveSettings* cfg, VkCommandBuffer cmd) {
    DlssRange bounds;
    uint32_t code = range(cfg, &bounds);
    if (code)
        return code;
    unsigned w = cfg->width, h = cfg->height;
    if (handle || !cmd || !w || !h ||
        !dlss_size(bounds, cfg->output_width, cfg->output_height, &w, &h) ||
        (cfg->preset == 5 && (w != cfg->output_width || h != cfg->output_height)))
        return 1;
    code = status(NVSDK_NGX_VULKAN_AllocateParameters(&parameters));
    if (!code && parameters) {
        nv_model(parameters, rr, cfg->preset, cfg->model);
        code = status(nv_create(device, cmd, &handle, parameters, rr, true, w, h, cfg->output_width,
                                cfg->output_height, nv_quality(cfg->preset)));
    }
    if (!code && handle && generate)
        code = live_generation_open(cfg, cmd);
    if (code || !handle) {
        release();
        return code ? code : 1;
    }
    active = *cfg;
    tenon_ngx_memory(capabilities, rr, generate, cfg->alpha != 0, w, h, cfg->output_width,
                     cfg->output_height);
    return 0;
}

static NVSDK_NGX_Resource_VK resource(const LiveImage* image, bool writable) {
    VkImageSubresourceRange sub = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 1, 0, 1};
    return NVSDK_NGX_Create_ImageView_Resource_VK(image->view, image->image, sub, image->format,
                                                  image->width, image->height, writable);
}

static uint32_t evaluate(LiveFrame* f) {
    if (!f || !handle || !f->cmd || !f->width || !f->height || f->width > active.width ||
        f->height > active.height)
        return 1;
    NVSDK_NGX_Resource_VK guides[GUIDE_COUNT], bias;
    for (unsigned i = 0; i < (rr ? GUIDE_COUNT : IMAGE_COUNT); ++i) {
        const LiveImage* image = &f->images[i];
        const bool output = i == OUTPUT_HDR;
        if (!image->view || !image->image ||
            image->width != (output ? active.output_width : active.width) ||
            image->height != (output ? active.output_height : active.height))
            return 1;
        guides[i] = resource(image, output);
    }
    if (f->bias.view)
        bias = resource(&f->bias, false);
    const NvEvaluation args = {.cmd = f->cmd,
                               .feature = handle,
                               .parameters = parameters,
                               .resources = guides,
                               .bias = f->bias.view ? &bias : NULL,
                               .width = f->width,
                               .height = f->height,
                               .reset = f->reset,
                               .x = f->jitter_x,
                               .y = f->jitter_y,
                               .ms = f->milliseconds,
                               .view = f->view,
                               .clip = f->clip};
    return status(rr ? nv_reconstruct(&args) : nv_upscale(&args));
}

TENON_EXPORT const LiveApi* tenon_ngx_live(uint32_t version, size_t bytes) {
    static const LiveApi api = {extensions,   connect_device, range,      create,
                                evaluate,     release,        disconnect, live_generation_limit,
                                live_generate};
    return version == LIVE_NGX_ABI && bytes == sizeof(api) ? &api : NULL;
}
