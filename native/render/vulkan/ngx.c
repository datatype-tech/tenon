#include "../../dlss.h"
#include "reconstruction.h"
#include <SDL3/SDL_filesystem.h>
#include <stdlib.h>
#include <string.h>
#include <wchar.h>
#include <nvsdk_ngx_helpers_vk.h>
#include <nvsdk_ngx_helpers.h>

typedef struct Ngx {
    NVSDK_NGX_Handle* feature;
    NVSDK_NGX_Parameter* parameters;
    bool initialized;
    Reconstruction bridge;
} Ngx;

static bool ok(NVSDK_NGX_Result r, const char* operation) {
    if (NVSDK_NGX_SUCCEED(r))
        return true;
    fprintf(stderr, "Tenon NGX: %s failed (0x%08x)\n", operation, (unsigned)r);
    return false;
}

static wchar_t* app_path(void) {
    char* utf8 = SDL_GetPrefPath("Tenon", "NGX");
    if (!utf8)
        return NULL;
    char* wide = SDL_iconv_string("UTF-32LE", "UTF-8", utf8, strlen(utf8) + 1);
    SDL_free(utf8);
    return (wchar_t*)wide;
}

bool ngx_extensions(VkInstance instance, VkPhysicalDevice gpu, const char** names,
                    uint32_t* count) {
    wchar_t* path = app_path();
    if (!path)
        return false;
    NVSDK_NGX_FeatureDiscoveryInfo info = {
        .SDKVersion = NVSDK_NGX_Version_API,
        .FeatureID = NVSDK_NGX_Feature_SuperSampling,
        .Identifier.IdentifierType = NVSDK_NGX_Application_Identifier_Type_Project_Id,
        .Identifier.v.ProjectDesc = {TENON_NGX_ID, NVSDK_NGX_ENGINE_TYPE_CUSTOM, TENON_SDK_VERSION},
        .ApplicationDataPath = path};
    VkExtensionProperties* extensions = NULL;
    uint32_t n = 0;
    NVSDK_NGX_Result result =
        gpu ? NVSDK_NGX_VULKAN_GetFeatureDeviceExtensionRequirements(instance, gpu, &info, &n,
                                                                     &extensions)
            : NVSDK_NGX_VULKAN_GetFeatureInstanceExtensionRequirements(&info, &n, &extensions);
    SDL_free(path);
    if (!ok(result, "Vulkan extension discovery") || (n && !extensions))
        return false;
    for (uint32_t i = 0; i < n; i++) {
        uint32_t j = 0;
        while (j < *count && strcmp(names[j], extensions[i].extensionName))
            ++j;
        if (j < *count)
            continue;
        if (*count >= MAX_REQUIRED_EXTENSIONS)
            return false;
        names[(*count)++] = extensions[i].extensionName;
    }
    return true;
}

bool ngx_open(Gpu* g) {
    Ngx* n = g->ngx = calloc(1, sizeof(Ngx));
    if (!n)
        return false;
    wchar_t* path = app_path();
    if (!path)
        return false;
    n->initialized = ok(NVSDK_NGX_VULKAN_Init_with_ProjectID(
                            TENON_NGX_ID, NVSDK_NGX_ENGINE_TYPE_CUSTOM, TENON_SDK_VERSION, path,
                            g->d.instance, g->d.gpu, g->d.device, vkGetInstanceProcAddr,
                            vkGetDeviceProcAddr, NULL, NVSDK_NGX_Version_API),
                        "Init");
    SDL_free(path);
    int available = 0;
    return n->initialized &&
           ok(NVSDK_NGX_VULKAN_GetCapabilityParameters(&n->parameters),
              "GetCapabilityParameters") &&
           ok(NVSDK_NGX_Parameter_GetI(n->parameters, NVSDK_NGX_Parameter_SuperSampling_Available,
                                       &available),
              "SuperSampling.Available") &&
           available;
}

static void release(Gpu* g) {
    Ngx* n = g->ngx;
    if (n->feature)
        NVSDK_NGX_VULKAN_ReleaseFeature(n->feature);
    n->feature = NULL;
    reconstruction_free(g, &n->bridge);
}

void ngx_close(Gpu* g) {
    Ngx* n = g->ngx;
    if (!n)
        return;
    release(g);
    if (n->parameters)
        NVSDK_NGX_VULKAN_DestroyParameters(n->parameters);
    if (n->initialized)
        NVSDK_NGX_VULKAN_Shutdown1(g->d.device);
    free(n);
    g->ngx = NULL;
}

static NVSDK_NGX_PerfQuality_Value quality(float scale) {
    if (scale >= 1)
        return NVSDK_NGX_PerfQuality_Value_DLAA;
    if (scale >= 0.62f)
        return NVSDK_NGX_PerfQuality_Value_MaxQuality;
    if (scale >= 0.54f)
        return NVSDK_NGX_PerfQuality_Value_Balanced;
    if (scale >= 0.42f)
        return NVSDK_NGX_PerfQuality_Value_MaxPerf;
    return NVSDK_NGX_PerfQuality_Value_UltraPerformance;
}

static bool create(Gpu* g, Frame* f) {
    Ngx* n = g->ngx;
    uint32_t w = f->scene.width, h = f->scene.height;
    uint32_t ow = f->resolved_width, oh = f->resolved_height;
    NVSDK_NGX_PerfQuality_Value q = quality((float)w / ow);
    unsigned opt_w, opt_h, max_w, max_h, min_w, min_h;
    float sharpness;
    if (!ok(NGX_DLSS_GET_OPTIMAL_SETTINGS(n->parameters, ow, oh, q, &opt_w, &opt_h, &max_w, &max_h,
                                          &min_w, &min_h, &sharpness),
            "GetOptimalSettings"))
        return false;
    if (w < min_w || w > max_w || h < min_h || h > max_h) {
        fprintf(stderr, "Tenon NGX: %ux%u outside supported range, recommended %ux%u\n", w, h,
                opt_w, opt_h);
        return false;
    }
    fprintf(stderr, "Tenon NGX: DLSS %ux%u -> %ux%u\n", w, h, ow, oh);
    NVSDK_NGX_DLSS_Create_Params settings = {.Feature = {w, h, ow, oh, q},
                                             .InFeatureCreateFlags =
                                                 NVSDK_NGX_DLSS_Feature_Flags_IsHDR |
                                                 NVSDK_NGX_DLSS_Feature_Flags_MVLowRes |
                                                 NVSDK_NGX_DLSS_Feature_Flags_AutoExposure};
    return reconstruction_create(g, &n->bridge, f) && commands_begin(g) &&
           ok(NGX_VULKAN_CREATE_DLSS_EXT1(g->d.device, g->cmd, 1, 1, &n->feature, n->parameters,
                                          &settings),
              "CreateFeature") &&
           commands_submit(g);
}

int32_t tenon_dlss_evaluate(int64_t id, double seconds, int32_t reset) {
    Frame* f = rt_frame(id);
    if (!f || !f->gpu || !f->gpu->ngx || f->completed || f->resolved_written ||
        f->resolved_width < 32 || f->resolved_height < 32 || !(seconds >= 0 && seconds <= 60))
        return 0;
    Gpu* g = f->gpu;
    Ngx* n = g->ngx;
    Surface* images = n->bridge.images;
    VkExtent3D in = images[INPUT_HDR].extent, out = images[OUTPUT_HDR].extent;
    if (!n->feature || in.width != f->scene.width || in.height != f->scene.height ||
        out.width != f->resolved_width || out.height != f->resolved_height) {
        release(g);
        if (!create(g, f)) {
            release(g);
            return 0;
        }
        reset = 1;
    }
    if (!reconstruction_begin(g, &n->bridge, f))
        return 0;
    NVSDK_NGX_Resource_VK r[IMAGE_COUNT];
    for (unsigned i = 0; i < IMAGE_COUNT; ++i) {
        Surface s = images[i];
        r[i] = NVSDK_NGX_Create_ImageView_Resource_VK(
            s.view, s.image, s.range, s.format, s.extent.width, s.extent.height, i == OUTPUT_HDR);
    }
    NVSDK_NGX_VK_DLSS_Eval_Params params = {
        .Feature = {.pInColor = &r[INPUT_HDR], .pInOutput = &r[OUTPUT_HDR]},
        .pInDepth = &r[INPUT_DEPTH],
        .pInMotionVectors = &r[INPUT_MOTION],
        .InRenderSubrectDimensions = {f->scene.width, f->scene.height},
        .InJitterOffsetX = f->scene.jitter.x,
        .InJitterOffsetY = f->scene.jitter.y,
        .InMVScaleX = 1,
        .InMVScaleY = 1,
        .InReset = reset,
        .InPreExposure = 1,
        .InExposureScale = 1,
        .InFrameTimeDeltaInMsec = seconds * 1000};
    if (!ok(NGX_VULKAN_EVALUATE_DLSS_EXT(g->cmd, n->feature, n->parameters, &params),
            "EvaluateFeature") || !reconstruction_end(g, &n->bridge, f))
        return 0;
    if (getenv("TENON_NGX_TRACE"))
        fprintf(stderr, "Tenon NGX: evaluated %ux%u -> %ux%u reset=%d\n", f->scene.width,
                f->scene.height, f->resolved_width, f->resolved_height, reset);
    return 1;
}
