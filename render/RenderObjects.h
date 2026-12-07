#pragma once

#include <cstdint>
#include <memory>
#include <vector>

#include "render/RenderGeometryState.h"
#include "render/RenderMaterialState.h"
#include "render/VulkanOfflineRenderer.h"
#include "tenon/render/RenderPipeline.h"

namespace tenon {
class JobSystem;
}

struct TenonRenderImage {
    TenonRenderImageDesc desc{};
    std::vector<float> radiance;
    std::vector<float> aovDepth;
    std::vector<float> aovMotion;
    std::vector<float> aovNormals;
    std::vector<float> aovAlbedo;
    std::vector<float> aovRoughness;
    std::vector<float> aovSpecularDistance;
    float exposureEv = 0.0f;
    bool rendered = false;
};

struct TenonRenderGeometryLibrary {
    tenon::render::GeometryLibraryState state;
};

struct TenonRenderMaterialLibrary {
    tenon::render::MaterialLibraryState state;
};

struct TenonRenderOffline {
    TenonRenderPath path = TENON_RENDER_PATH_CPU_REFERENCE_RAY_TRACING;
    uint32_t workers = 0;
    bool denoise = false;
    TenonRenderFeatureSet features{};
    std::unique_ptr<tenon::render::VulkanOfflineRenderer> vulkan;
    std::unique_ptr<tenon::JobSystem> jobs;
    ~TenonRenderOffline();
};
