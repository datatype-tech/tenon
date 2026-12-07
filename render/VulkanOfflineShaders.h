#pragma once

#include <string>

#include "render/VulkanOfflineAovShader.h"
#include "render/VulkanOfflineClosestHitShader.h"
#include "render/VulkanOfflineGiShader.h"
#include "render/VulkanOfflineLensShader.h"
#include "render/VulkanOfflineMainShader.h"
#include "render/VulkanOfflineMissShader.h"
#include "render/VulkanOfflinePhysicalSkyShader.h"
#include "render/VulkanOfflineRayGenBody.h"
#include "render/VulkanOfflineRayGenShader.h"
#include "render/VulkanOfflineShaderLayout.h"
#include "render/VulkanOfflineShaderShading.h"
#include "render/VulkanOfflineTemporalShader.h"

namespace tenon::render {

/** One copy of the shared records and helpers, in source order. */
inline std::string vulkanOfflineShaderCommon() {
    return std::string(kVulkanOfflineShaderLayout) +
           kVulkanOfflinePhysicalSkyShader + kVulkanOfflineShaderShading;
}

/** Builds a complete GLSL stage from the shared declarations and bindings. */
inline std::string buildVulkanOfflineShader(const char* bindings, const char* body) {
    return std::string(kVulkanOfflineStagePrefix) + vulkanOfflineShaderCommon() +
           bindings + body;
}

/** Ray generation needs the AOV store helpers between bindings and main. */
inline std::string buildVulkanOfflineRayGenShader() {
    return std::string(kVulkanOfflineStagePrefix) + vulkanOfflineShaderCommon() +
           kVulkanOfflineRayGenBindings + kVulkanOfflineAovShaderBody +
           kVulkanOfflineGiShaderBody + kVulkanOfflineTemporalShaderBody +
           kVulkanOfflineRayGenBody + kVulkanOfflineLensShaderBody +
           kVulkanOfflineMainShaderBody;
}

} // namespace tenon::render
