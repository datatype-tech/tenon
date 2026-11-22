#pragma once

#include <string>

#include "render/VulkanOfflineAovShader.h"
#include "render/VulkanOfflineGiShader.h"
#include "render/VulkanOfflineMainShader.h"
#include "render/VulkanOfflineTemporalShader.h"
#include "render/VulkanOfflineClosestHitShader.h"
#include "render/VulkanOfflineMissShader.h"
#include "render/VulkanOfflineRayGenBody.h"
#include "render/VulkanOfflineRayGenShader.h"
#include "render/VulkanOfflineShaderCommon.h"

namespace tenon::render {

/** Builds a complete GLSL stage from the shared declarations and bindings. */
inline std::string buildVulkanOfflineShader(const char* bindings,
                                            const char* body)
{
    return std::string(kVulkanOfflineStagePrefix) +
           kVulkanOfflineShaderCommon + bindings + body;
}

/** Ray generation needs the AOV store helpers between bindings and main. */
inline std::string buildVulkanOfflineRayGenShader()
{
    return std::string(kVulkanOfflineStagePrefix) +
           kVulkanOfflineShaderCommon + kVulkanOfflineRayGenBindings +
           kVulkanOfflineAovShaderBody + kVulkanOfflineGiShaderBody +
           kVulkanOfflineTemporalShaderBody + kVulkanOfflineRayGenBody +
           kVulkanOfflineMainShaderBody;
}

} // namespace tenon::render
