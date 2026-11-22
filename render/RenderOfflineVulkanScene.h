#pragma once

#include <string>
#include <vector>

#include "render/VulkanOfflineSceneDesc.h"
#include "render/VulkanOfflineStatus.h"
#include "tenon/render/RenderPipeline.h"

namespace tenon::render {

/** Owns the adapter-side arrays referenced by a VulkanOfflineSceneDesc. */
struct VulkanOfflineFrameScene {
    std::vector<VulkanOfflineMaterial> materials;
    std::vector<VulkanOfflineLight> lights;
    VulkanOfflineSky sky{};
    bool has_sky = false;
    VulkanOfflineSceneDesc scene{};
};

/** Maps the public frame descriptor onto the stable offline-backend format. */
VulkanOfflineStatus prepareVulkanOfflineFrameScene(
    const TenonRenderFrameDesc& frame, VulkanOfflineFrameScene& out,
    std::string& error);

} // namespace tenon::render
