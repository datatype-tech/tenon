#include "generation_internal.hpp"
#include <cstring>

void generation_destroy(Gpu* g) {
    Generation* gen = g->ngx->generation;
    if (!gen)
        return;
#ifndef TENON_NGX_MODULE
    if (gen->feature)
        NVSDK_NGX_VULKAN_ReleaseFeature(gen->feature);
    if (gen->parameters)
        NVSDK_NGX_VULKAN_DestroyParameters(gen->parameters);
#endif
    surface_free(&g->d, &gen->real);
    surface_free(&g->d, &gen->hudless);
    surface_free(&g->d, &gen->output);
    surface_free(&g->d, &gen->alpha);
    delete gen;
    g->ngx->generation = nullptr;
}

bool generation_create(Gpu* g, unsigned multiplier, unsigned target, unsigned width,
                       unsigned height) {
    Ngx* n = g->ngx;
#ifdef TENON_NGX_MODULE
    const unsigned maximum = n->api->generation_limit();
    const unsigned limit = maximum >= 2 && maximum <= 6 ? maximum - 1 : 0;
#else
    unsigned limit = 1;
    NVSDK_NGX_Parameter_GetUI(n->capabilities, NVSDK_NGX_DLSSG_Parameter_MultiFrameCountMax,
                              &limit);
#endif
    if (!limit || (multiplier && (multiplier < 2 || multiplier - 1 > limit))) {
        fprintf(stderr, "Tenon NGX: %ux requested, runtime supports up to %ux\n", multiplier,
                limit + 1);
        return false;
    }
    Generation* gen = n->generation = new (std::nothrow) Generation{};
    if (!gen)
        return false;
    gen->fixed = multiplier;
    gen->target = target;
    gen->limit = (limit < 5 ? limit : 5) + 1;
    if (!multiplier)
        fprintf(stderr, "Tenon NGX: adaptive range=1..%u target=%u\n", gen->limit, target);
    const auto format = VK_FORMAT_R8G8B8A8_UNORM;
#ifndef TENON_NGX_MODULE
    if (!ngx_ok(NVSDK_NGX_VULKAN_AllocateParameters(&gen->parameters), "DLSS-G parameters"))
        return false;
#endif
    if (!surface_create(&g->d, &gen->output, format, present_enabled(g) ? 0 : 4, true, width,
                        height))
        return false;
#if defined(TENON_NGX_MODULE) ||                                                                   \
    defined(NVSDK_NGX_DLSSG_Parameter_UserInterfaceRecompositionEnabled)
    const char* ui = std::getenv("TENON_DLSS_UI_ALPHA");
    if (!ui || std::strcmp(ui, "0") != 0) {
        if (!surface_create(&g->d, &gen->alpha, VK_FORMAT_R8_UNORM, 1, false, width, height))
            return false;
#ifndef TENON_NGX_MODULE
        NVSDK_NGX_Parameter_SetUI(gen->parameters,
                                  NVSDK_NGX_DLSSG_Parameter_UserInterfaceRecompositionEnabled, 1);
#endif
    }
#endif
#ifdef TENON_NGX_MODULE
    /** The adapter creates reconstruction and frame generation in one command buffer. */
    return true;
#else
    if (!commands_begin(g))
        return false;
    const auto input = n->bridge.images[INPUT_HDR].extent;
    const bool dynamic = n->resolution.target != 0;
    NVSDK_NGX_DLSSG_Create_Params params{width, height, format, input.width, input.height, dynamic};
    /** Some Vulkan SDK headers forward only the backbuffer fields to CreateFeature. */
    NVSDK_NGX_Parameter_SetUI(gen->parameters, NVSDK_NGX_DLSSG_Parameter_InternalWidth,
                              input.width);
    NVSDK_NGX_Parameter_SetUI(gen->parameters, NVSDK_NGX_DLSSG_Parameter_InternalHeight,
                              input.height);
    NVSDK_NGX_Parameter_SetUI(gen->parameters, NVSDK_NGX_DLSSG_Parameter_DynamicResolution,
                              dynamic);
    return ngx_ok(NGX_VK_CREATE_DLSSG(g->cmd, 1, 1, &gen->feature, gen->parameters, &params),
                  "CreateFrameGeneration") &&
           gen->feature && commands_submit(g);
#endif
}
