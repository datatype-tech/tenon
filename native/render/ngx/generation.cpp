#define VK_NO_PROTOTYPES
#include "generation.h"
#include "frame_view.h"
#include "camera.hpp"
#include <nvsdk_ngx_helpers_vk.h>

static NVSDK_NGX_Handle* feature;
static NVSDK_NGX_Parameter* parameters;
static uint32_t limit;
static LiveSettings active;
static Projection previous;
static uint64_t serial;
static uint32_t next_index, count;

static uint32_t status(NVSDK_NGX_Result result) {
    return NVSDK_NGX_SUCCEED(result) ? 0 : (uint32_t)result;
}

uint32_t live_generation_support(NVSDK_NGX_Parameter* caps) {
    limit = 0;
    if (!caps)
        return 0;
    unsigned extra = 1;
    if (status(
            NVSDK_NGX_Parameter_GetUI(caps, NVSDK_NGX_DLSSG_Parameter_MultiFrameCountMax, &extra)))
        extra = 1;
    if (!extra)
        return (uint32_t)NVSDK_NGX_Result_FAIL_FeatureNotSupported;
    limit = extra < 5 ? extra + 1 : 6;
    return 0;
}

uint32_t live_generation_limit(void) {
    return limit;
}

void live_generation_close(void) {
    if (feature)
        NVSDK_NGX_VULKAN_ReleaseFeature(feature);
    if (parameters)
        NVSDK_NGX_VULKAN_DestroyParameters(parameters);
    parameters = nullptr;
    feature = nullptr;
    serial = count = 0;
    next_index = 1;
}

uint32_t live_generation_open(const LiveSettings* cfg, VkCommandBuffer cmd) {
    if (feature || parameters || limit < 2 || !cfg || !cmd)
        return 1;
    uint32_t code = status(NVSDK_NGX_VULKAN_AllocateParameters(&parameters));
    if (code || !parameters)
        return code ? code : 1;
    active = *cfg;
    next_index = 1;
    NVSDK_NGX_DLSSG_Create_Params spec{
        cfg->output_width, cfg->output_height, VK_FORMAT_R8G8B8A8_UNORM,
        cfg->width,        cfg->height,        cfg->dynamic != 0};
    NVSDK_NGX_Parameter_SetUI(parameters, NVSDK_NGX_DLSSG_Parameter_InternalWidth, cfg->width);
    NVSDK_NGX_Parameter_SetUI(parameters, NVSDK_NGX_DLSSG_Parameter_InternalHeight, cfg->height);
    NVSDK_NGX_Parameter_SetUI(parameters, NVSDK_NGX_DLSSG_Parameter_DynamicResolution,
                              cfg->dynamic);
#ifdef NVSDK_NGX_DLSSG_Parameter_UserInterfaceRecompositionEnabled
    if (cfg->alpha)
        NVSDK_NGX_Parameter_SetUI(parameters,
                                  NVSDK_NGX_DLSSG_Parameter_UserInterfaceRecompositionEnabled, 1);
#endif
    code = status(NGX_VK_CREATE_DLSSG(cmd, 1, 1, &feature, parameters, &spec));
    return !code && !feature ? 1 : code;
}

static bool valid(const LiveImage& image, VkFormat format, uint32_t w, uint32_t h) {
    return image.image && image.view && image.width == w && image.height == h &&
           image.format == format;
}

static NVSDK_NGX_Resource_VK resource(const LiveImage& image, bool writable = false) {
    VkImageSubresourceRange range{VK_IMAGE_ASPECT_COLOR_BIT, 0, 1, 0, 1};
    return NVSDK_NGX_Create_ImageView_Resource_VK(image.view, image.image, range, image.format,
                                                  image.width, image.height, writable);
}

/** Submit each intermediate frame in order. Commit the camera only after the
 * last sample so all interpolated frames use the same real-frame pair. */
uint32_t live_generate(const LiveFrame* f, const LiveInterpolation* fg) {
    if (!f || !fg || !feature || !f->cmd || !f->width || !f->height || f->width > active.width ||
        f->height > active.height || !fg->serial || !fg->count || fg->count >= limit ||
        fg->index != next_index)
        return 1;
    if (fg->index == 1 ? (!fg->reset && (!serial || fg->serial != serial + 1))
                       : (fg->serial != serial || fg->count != count))
        return 1;

    const auto w = active.output_width, h = active.output_height;
    const auto format = VK_FORMAT_R8G8B8A8_UNORM;
    if (!valid(fg->backbuffer, format, w, h) || !valid(fg->hudless, format, w, h) ||
        !valid(fg->output, format, w, h) ||
        (active.alpha && !valid(fg->alpha, VK_FORMAT_R8_UNORM, w, h)) ||
        !valid(f->images[INPUT_DEPTH], VK_FORMAT_R32_SFLOAT, active.width, active.height) ||
        !valid(f->images[INPUT_MOTION], VK_FORMAT_R32G32_SFLOAT, active.width, active.height))
        return 1;
    Projection camera;
    if (!live_projection(f, &camera))
        return 1;
    NVSDK_NGX_DLSSG_Opt_Eval_Params options{};
    fill_camera(options, camera, fg->reset ? camera : previous, f->near_depth, f->far_depth,
                f->clip[15] != 0, fg->reset != 0, f->jitter_x, f->jitter_y, f->width, f->height, w,
                h);
    options.multiFrameCount = fg->count;
    options.multiFrameIndex = fg->index;
    auto input = resource(fg->backbuffer);
    auto base = resource(fg->hudless);
    auto output = resource(fg->output, true);
    auto motion = resource(f->images[INPUT_MOTION]);
    auto depth = resource(f->images[INPUT_DEPTH]);
    NVSDK_NGX_VK_DLSSG_Eval_Params params{};
    params.pBackbuffer = &input;
    params.pHudless = &base;
    params.pOutputInterpFrame = &output;
    params.pMVecs = &motion;
    params.pDepth = &depth;
#ifdef NVSDK_NGX_DLSSG_Parameter_UserInterfaceRecompositionEnabled
    NVSDK_NGX_Resource_VK mask{};
    if (active.alpha) {
        mask = resource(fg->alpha);
        params.pUIAlpha = &mask;
        options.uiAlphaSubrectSize = options.backbufferSubrectSize;
    }
#endif
    NVSDK_NGX_Parameter_SetULL(parameters, NVSDK_NGX_DLSSG_Parameter_BackbufferFrameID, fg->serial);
    uint32_t code = status(NGX_VK_EVALUATE_DLSSG(f->cmd, feature, parameters, &params, &options));
    if (!code) {
        serial = fg->serial;
        count = fg->count;
        if (++next_index > count) {
            previous = camera;
            next_index = 1;
        }
    }
    return code;
}
