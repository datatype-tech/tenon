#include "ngx.h"
#include "../ngx/runtime.h"
#include "../ngx/capabilities.h"
#include <SDL3/SDL_filesystem.h>
#include <stdlib.h>
#include <string.h>
#include <wchar.h>

static wchar_t* app_path(void) {
    char* utf8 = SDL_GetPrefPath("Tenon", "NGX");
    if (!utf8)
        return NULL;
    char* wide = SDL_iconv_string("UTF-32LE", "UTF-8", utf8, strlen(utf8) + 1);
    SDL_free(utf8);
    return (wchar_t*)wide;
}

static bool required(NVSDK_NGX_Feature feature, VkInstance instance, VkPhysicalDevice gpu,
                     const char** names, uint32_t* count, NgxNames storage) {
    NgxRuntime runtime;
    if (!ngx_runtime(&runtime)) {
        fputs("Tenon NGX: invalid TENON_NGX_RUNTIME_DIR\n", stderr);
        return false;
    }
    wchar_t* path = app_path();
    if (!path)
        return false;
    NVSDK_NGX_FeatureDiscoveryInfo info = {
        .SDKVersion = NVSDK_NGX_Version_API,
        .FeatureID = feature,
        .Identifier.IdentifierType = NVSDK_NGX_Application_Identifier_Type_Project_Id,
        .Identifier.v.ProjectDesc = {TENON_NGX_ID, NVSDK_NGX_ENGINE_TYPE_CUSTOM, TENON_SDK_VERSION},
        .ApplicationDataPath = path,
        .FeatureInfo = ngx_search(&runtime)};
    VkExtensionProperties* extensions = NULL;
    uint32_t n = 0;
    NVSDK_NGX_Result result =
        gpu ? NVSDK_NGX_VULKAN_GetFeatureDeviceExtensionRequirements(instance, gpu, &info, &n,
                                                                     &extensions)
            : NVSDK_NGX_VULKAN_GetFeatureInstanceExtensionRequirements(&info, &n, &extensions);
    SDL_free(path);
    if (!ngx_ok(result, "Vulkan extension discovery") || (n && !extensions))
        return false;
    for (uint32_t i = 0; i < n; i++) {
        uint32_t j = 0;
        while (j < *count && strcmp(names[j], extensions[i].extensionName))
            ++j;
        if (j < *count)
            continue;
        if (*count >= MAX_REQUIRED_EXTENSIONS)
            return false;
        memcpy(storage[*count], extensions[i].extensionName, VK_MAX_EXTENSION_NAME_SIZE);
        names[*count] = storage[*count];
        ++*count;
    }
    return true;
}

/** Query each requested feature before creating either Vulkan object. */
bool ngx_extensions(const Device* d, VkPhysicalDevice gpu, const char** names, uint32_t* count,
                    NgxNames storage) {
    const unsigned features = d->dlss;
    VkInstance instance = d->instance;
    NVSDK_NGX_Feature primary =
        features & NGX_RR ? NVSDK_NGX_Feature_RayReconstruction : NVSDK_NGX_Feature_SuperSampling;
    if (!required(primary, instance, gpu, names, count, storage))
        return false;
    return !(features & NGX_FG) ||
           required(NVSDK_NGX_Feature_FrameGeneration, instance, gpu, names, count, storage);
}

bool ngx_open(Gpu* g) {
    Ngx* n = g->ngx = calloc(1, sizeof(Ngx));
    if (!n)
        return false;
    NgxRuntime runtime;
    if (!ngx_runtime(&runtime)) {
        fputs("Tenon NGX: invalid TENON_NGX_RUNTIME_DIR\n", stderr);
        return false;
    }
    wchar_t* path = app_path();
    if (!path)
        return false;
    n->initialized = ngx_ok(NVSDK_NGX_VULKAN_Init_with_ProjectID(
                                TENON_NGX_ID, NVSDK_NGX_ENGINE_TYPE_CUSTOM, TENON_SDK_VERSION, path,
                                g->d.instance, g->d.gpu, g->d.device, vkGetInstanceProcAddr,
                                vkGetDeviceProcAddr, ngx_search(&runtime), NVSDK_NGX_Version_API),
                            "Init");
    SDL_free(path);
    return n->initialized &&
           ngx_ok(NVSDK_NGX_VULKAN_GetCapabilityParameters(&n->capabilities), "Capabilities") &&
           !tenon_require_features(n->capabilities, g->d.dlss & NGX_RR, g->d.dlss & NGX_FG);
}

void ngx_close(Gpu* g) {
    Ngx* n = g->ngx;
    if (!n)
        return;
    ngx_release(g);
    if (n->capabilities)
        NVSDK_NGX_VULKAN_DestroyParameters(n->capabilities);
    if (n->initialized)
        NVSDK_NGX_VULKAN_Shutdown1(g->d.device);
    free(n);
    g->ngx = NULL;
}
