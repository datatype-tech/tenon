#include "generation_internal.hpp"
#ifdef TENON_NGX_MODULE
struct Interpolation {
    unsigned multiFrameIndex, multiFrameCount;
    bool reset;
};
#else
#include "generation_camera.hpp"
using Interpolation = NVSDK_NGX_DLSSG_Opt_Eval_Params;
#endif
#include <cstring>

static bool interpolate(Gpu* g, Generation& gen, Interpolation& options) {
    if (!commands_begin(g))
        return false;
    if (options.multiFrameIndex == 1 && !generation_inputs(g, gen))
        return false;
    surface_target(g, &gen.output);
    gpu_time_mark(g, TIME_INPUT);
#ifdef TENON_NGX_MODULE
    Ngx* n = g->ngx;
    LiveInterpolation input{};
    input.backbuffer = ngx_image(gen.source);
    input.hudless = ngx_image(gen.base);
    input.output = ngx_image(&gen.output);
    if (gen.alpha.image)
        input.alpha = ngx_image(&gen.alpha);
    input.serial = n->serial;
    input.index = options.multiFrameIndex;
    input.count = options.multiFrameCount;
    input.reset = options.reset;
    n->frame.cmd = g->cmd;
    if (!ngx_ok(n->api->generate(&n->frame, &input), "EvaluateFrameGeneration"))
        return false;
#else
    auto* images = g->ngx->bridge.images;
    auto real = ngx_resource(gen.source, false);
    auto hudless = ngx_resource(gen.base, false);
    auto motion = ngx_resource(images + INPUT_MOTION, false);
    auto depth = ngx_resource(images + INPUT_DEPTH, false);
    auto output = ngx_resource(&gen.output, true);
    NVSDK_NGX_VK_DLSSG_Eval_Params params{};
    params.pBackbuffer = &real;
    params.pMVecs = &motion;
    params.pDepth = &depth;
    params.pHudless = &hudless;
    params.pOutputInterpFrame = &output;
#ifdef NVSDK_NGX_DLSSG_Parameter_UserInterfaceRecompositionEnabled
    NVSDK_NGX_Resource_VK alpha{};
    if (gen.alpha.image) {
        alpha = ngx_resource(&gen.alpha, false);
        params.pUIAlpha = &alpha;
        options.uiAlphaSubrectSize = options.backbufferSubrectSize;
    }
#endif
    NVSDK_NGX_Parameter_SetULL(gen.parameters, NVSDK_NGX_DLSSG_Parameter_BackbufferFrameID,
                               g->ngx->serial);
    if (!ngx_ok(NGX_VK_EVALUATE_DLSSG(g->cmd, gen.feature, gen.parameters, &params, &options),
                "EvaluateFrameGeneration"))
        return false;
#endif
    if (gen.device && gen.base != gen.source && options.multiFrameIndex == options.multiFrameCount)
        surface_blit_sampled(g, gen.base);
    gpu_time_mark(g, TIME_GENERATE);
    if (present_enabled(g))
        return present_generated(g, &gen.output, !options.reset);
    return surface_download(g, &gen.output);
}

/** Avoid accumulating timing debt when readback or the window system takes longer than a slot. */
static void pace(uint64_t start, uint64_t offset) {
    uint64_t now = SDL_GetTicksNS();
    if (start + offset > now)
        SDL_DelayPrecise(start + offset - now);
}

bool generation_present(const Frame* frame, uint8_t* pixels, bool (*refresh)(bool), bool* shown) {
    Gpu* g = frame->gpu;
    Ngx* n = g ? g->ngx : nullptr;
    Generation* gen = n ? n->generation : nullptr;
    if (!gen || gen->presented == n->serial)
        return true;
    bool reset = n->reset || !gen->presented || gen->presented + 1 != n->serial;
    uint64_t now = SDL_GetTicksNS();
    uint64_t interval = now - gen->last_time;
    if (!gen->fixed && (!gen->hz || n->serial % 60 == 1))
        gen->hz = gen->target ? gen->target : present_refresh();
    const unsigned factor = cadence_plan(&gen->cadence, gen->fixed, gen->limit, gen->hz, interval,
                                         frame->interpolation_paused, &reset);
    if (!gen->fixed && std::getenv("TENON_NGX_TRACE"))
        fprintf(stderr, "Tenon NGX: adaptive factor=%u hz=%u\n", factor, gen->hz);
    if (factor == 1) {
        gen->last_time = now;
        gen->presented = n->serial;
        return true;
    }
    gen->device =
        frame->device_output && (!frame->display_ready || hud_queue(frame)) && present_enabled(g);
    if (!gen->device && (!pixels || !refresh || frame->display_count != frame->resolved_count ||
                         gen->background != n->serial))
        return false;
    const unsigned count = factor - 1;
    Interpolation settings{};
#ifdef TENON_NGX_MODULE
    settings.reset = reset;
#else
    if (!generation_camera(settings, *frame, gen->previous, reset))
        return false;
#endif
    settings.multiFrameCount = count;
    if (!gen->device)
        generation_pack(gen->real, *frame);
    uint64_t slot = cadence_slot(factor, gen->hz, interval);
    const bool direct = present_enabled(g);
    for (unsigned i = 1; i <= count; ++i) {
        if (direct && !reset)
            pace(now, (i - 1) * slot);
        settings.multiFrameIndex = i;
        if (!interpolate(g, *gen, settings))
            return false;
        if (reset)
            continue;
        if (gen->capture && gen->requested == n->serial && !generation_store(g, *gen, i, direct))
            return false;
        if (direct)
            continue;
        const auto* rgba = static_cast<const uint8_t*>(gen->output.staging.mapped);
        for (size_t k = 0; k < frame->display_count; ++k)
            std::memcpy(pixels + 3 * k, rgba + 4 * k, 3);
        pace(now, (i - 1) * slot);
        if (!refresh(false))
            return false;
    }
    if (!reset)
        pace(now, count * slot);
    if (direct) {
        if (!present_sampled(g, gen->source))
            return false;
        *shown = true;
    }
    if (std::getenv("TENON_NGX_TRACE"))
        fprintf(stderr, "Tenon NGX: generated=%u reset=%d\n", reset ? 0 : count, reset);
    gen->previous = frame->scene.current;
    gen->last_time = SDL_GetTicksNS();
    gen->presented = n->serial;
    return true;
}
