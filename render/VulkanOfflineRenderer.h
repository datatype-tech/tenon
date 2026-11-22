#pragma once

#include <cstdint>
#include <memory>
#include <string>
#include <vector>

#include "render/RenderFrameData.h"
#include "render/VulkanOfflineSceneDesc.h"
#include "render/VulkanOfflineStatus.h"
#include "tenon/render/RenderImage.h"

namespace tenon::render {

/**
 * Headless Vulkan ray tracing renderer. It owns the device, acceleration
 * structures, RGBA32F target and RT pipeline; render() rebuilds the scene and
 * writes tightly packed top-to-bottom linear RGBA32F radiance. Instances are
 * intentionally single-threaded.
 */
class VulkanOfflineRenderer {
public:
    VulkanOfflineRenderer();
    ~VulkanOfflineRenderer();
    VulkanOfflineRenderer(const VulkanOfflineRenderer&) = delete;
    VulkanOfflineRenderer& operator=(const VulkanOfflineRenderer&) = delete;

    /** Creates the headless device and verifies RT pipeline support. */
    bool initialize(bool enable_validation, std::string& error);
    void shutdown() noexcept;

    VulkanOfflineStatus render(const VulkanOfflineSceneDesc& scene,
                               const TenonRenderImageDesc& image,
                               std::vector<float>& radiance,
                               std::string& error,
                               FrameAovs* aovs = nullptr,
                               bool denoise = false);

    const char* deviceName() const noexcept;
    uint32_t featureFlags() const noexcept;
    bool initialized() const noexcept;

private:
    struct Impl;
    std::unique_ptr<Impl> impl_;
};

/** One-shot convenience for tests and simple adapters; recreates the device. */
VulkanOfflineStatus renderVulkanOfflineFrame(
    const VulkanOfflineSceneDesc& scene, const TenonRenderImageDesc& image,
    std::vector<float>& radiance, FrameAovs* aovs, std::string& device_name,
    uint32_t& feature_flags, std::string& error);

} // namespace tenon::render
