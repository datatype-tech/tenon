#ifndef TENON_NGX_DISCOVERY_H
#define TENON_NGX_DISCOVERY_H
#include "live.h"
#include "runtime.h"
#include <nvsdk_ngx_vk.h>

/** Query only the instance or device extensions needed for this request.
 * Copy the names before the next SDK call can invalidate its result. */
static uint32_t status(NVSDK_NGX_Result result) {
    return NVSDK_NGX_SUCCEED(result) ? 0 : (uint32_t)result;
}

static uint32_t required(const NgxRuntime* search, const LiveDevice* host, LiveExtensions* out,
                         NVSDK_NGX_Feature feature) {
    NVSDK_NGX_FeatureDiscoveryInfo info = {
        .SDKVersion = NVSDK_NGX_Version_API,
        .FeatureID = feature,
        .Identifier.IdentifierType = NVSDK_NGX_Application_Identifier_Type_Project_Id,
        .Identifier.v.ProjectDesc = {TENON_NGX_ID, NVSDK_NGX_ENGINE_TYPE_CUSTOM, TENON_SDK_VERSION},
        .ApplicationDataPath = host->directory,
        .FeatureInfo = ngx_search(search)};
    VkExtensionProperties* props = NULL;
    uint32_t count = 0;
    uint32_t code = status(host->gpu ? NVSDK_NGX_VULKAN_GetFeatureDeviceExtensionRequirements(
                                           host->instance, host->gpu, &info, &count, &props)
                                     : NVSDK_NGX_VULKAN_GetFeatureInstanceExtensionRequirements(
                                           &info, &count, &props));
    if (code)
        return code;
    if (count > LIVE_NGX_EXTENSIONS || (count && !props))
        return 1;
    for (unsigned i = 0; i < count; ++i) {
        if (!memchr(props[i].extensionName, 0, VK_MAX_EXTENSION_NAME_SIZE))
            return 1;
        uint32_t j = 0;
        while (j < out->count && strcmp(out->names[j], props[i].extensionName))
            ++j;
        if (j < out->count)
            continue;
        if (out->count == LIVE_NGX_EXTENSIONS)
            return 1;
        memcpy(out->names[out->count++], props[i].extensionName, VK_MAX_EXTENSION_NAME_SIZE);
    }
    return 0;
}

/** Combine extension lists without duplicate names when generation is enabled.
 * @param host Device selection and requested reconstruction flags.
 * @param out Fixed-capacity storage owned by the player.
 * @return Zero on success or the failing SDK result.
 */
static uint32_t extensions(const LiveDevice* host, LiveExtensions* out) {
    if (!host || !out || !host->directory || host->flags & ~(LIVE_NGX_RR | LIVE_NGX_FG))
        return 1;
    static NgxRuntime search;
    if (!ngx_runtime(&search))
        return 1;
    out->count = 0;
    uint32_t code = required(&search, host, out,
                             host->flags & LIVE_NGX_RR ? NVSDK_NGX_Feature_RayReconstruction
                                                       : NVSDK_NGX_Feature_SuperSampling);
    if (code || !(host->flags & LIVE_NGX_FG))
        return code;
    return required(&search, host, out, NVSDK_NGX_Feature_FrameGeneration);
}

#endif
