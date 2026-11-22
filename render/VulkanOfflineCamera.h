#pragma once

#include <string>

#include "render/VulkanOfflineGpuLayout.h"
#include "tenon/render/RenderCamera.h"
#include "tenon/render/RenderTypes.h"

namespace tenon::render {

/**
 * Validates a camera with the same rules as the CPU reference path and fills
 * the ray-generation push constants. Sample count, seed, environment and light
 * count are filled by the scene builder.
 */
bool buildOfflineCamera(const TenonRenderCameraDesc& desc,
                        TenonRenderExtent extent,
                        VulkanOfflinePushConstants& out, std::string& error);

bool buildOfflineCameraHistory(const TenonRenderCameraDesc& current,
                               const TenonRenderCameraDesc* previous,
                               TenonRenderExtent extent,
                               VulkanOfflineGpuCameraHistory& out,
                               std::string& error);

} // namespace tenon::render
