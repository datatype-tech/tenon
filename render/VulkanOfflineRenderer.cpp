#include "render/VulkanOfflineRenderer.h"

#include <utility>

#include "render/VulkanOfflineRendererState.h"

namespace tenon::render {

VulkanOfflineRenderer::VulkanOfflineRenderer()
    : impl_(std::make_unique<Impl>())
{
}

VulkanOfflineRenderer::~VulkanOfflineRenderer()
{
    shutdown();
}

bool VulkanOfflineRenderer::initialize(bool enable_validation,
                                       std::string& error)
{
    if (impl_->initialized) {
        return true;
    }
    std::string context_error;
    if (!impl_->context.initializeHeadless(enable_validation, context_error)) {
        error = "headless Vulkan ray tracing is unavailable: " + context_error;
        return false;
    }
    const VulkanOfflineStatus pipeline_status =
        impl_->pipeline.initialize(impl_->context, error);
    if (pipeline_status != VulkanOfflineStatus::Ok) {
        error = "offline Vulkan ray tracing pipeline creation failed: " + error;
        impl_->pipeline.shutdown(impl_->context.device());
        impl_->context.shutdown();
        return false;
    }

    VkCommandPoolCreateInfo pool_info{};
    pool_info.sType = VK_STRUCTURE_TYPE_COMMAND_POOL_CREATE_INFO;
    pool_info.flags = VK_COMMAND_POOL_CREATE_RESET_COMMAND_BUFFER_BIT;
    pool_info.queueFamilyIndex = impl_->context.queue_family();
    if (vkCreateCommandPool(impl_->context.device(), &pool_info, nullptr,
                            &impl_->command_pool) != VK_SUCCESS) {
        error = "failed to create the offline command pool";
        impl_->pipeline.shutdown(impl_->context.device());
        impl_->context.shutdown();
        return false;
    }
    VkCommandBufferAllocateInfo allocation{};
    allocation.sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_ALLOCATE_INFO;
    allocation.commandPool = impl_->command_pool;
    allocation.level = VK_COMMAND_BUFFER_LEVEL_PRIMARY;
    allocation.commandBufferCount = 1;
    if (vkAllocateCommandBuffers(impl_->context.device(), &allocation,
                                 &impl_->command_buffer) != VK_SUCCESS) {
        error = "failed to allocate the offline command buffer";
        vkDestroyCommandPool(impl_->context.device(), impl_->command_pool,
                             nullptr);
        impl_->command_pool = VK_NULL_HANDLE;
        impl_->pipeline.shutdown(impl_->context.device());
        impl_->context.shutdown();
        return false;
    }

    impl_->device_name = impl_->context.properties().deviceName;
    impl_->feature_flags = TENON_RENDER_FEATURE_RAY_TRACED_SHADOWS |
                           TENON_RENDER_FEATURE_GPU_DENOISING;
    impl_->initialized = true;
    error.clear();
    return true;
}

void VulkanOfflineRenderer::shutdown() noexcept
{
    if (impl_) {
        impl_->shutdown();
    }
}

VulkanOfflineStatus VulkanOfflineRenderer::render(
    const VulkanOfflineSceneDesc& scene, const TenonRenderImageDesc& image,
    std::vector<float>& radiance, std::string& error, FrameAovs* aovs,
    bool denoise)
{
    if (!impl_->initialized && !initialize(false, error)) {
        return VulkanOfflineStatus::Unsupported;
    }
    return impl_->render(scene, image, radiance, aovs, error, denoise);
}

const char* VulkanOfflineRenderer::deviceName() const noexcept
{
    return impl_->device_name.c_str();
}

uint32_t VulkanOfflineRenderer::featureFlags() const noexcept
{
    return impl_->feature_flags;
}

bool VulkanOfflineRenderer::initialized() const noexcept
{
    return impl_->initialized;
}

void VulkanOfflineRenderer::Impl::shutdown() noexcept
{
    const VkDevice device = context.device();
    if (device != VK_NULL_HANDLE) {
        vkDeviceWaitIdle(device);
    }
    if (device != VK_NULL_HANDLE && command_pool != VK_NULL_HANDLE) {
        vkDestroyCommandPool(device, command_pool, nullptr);
    }
    command_pool = VK_NULL_HANDLE;
    command_buffer = VK_NULL_HANDLE;
    denoiser.shutdown(device);
    pipeline.shutdown(device);
    aov.shutdown(device);
    history.shutdown(device);
    denoise_target.shutdown(device);
    target.shutdown(device);
    scene.shutdown(device);
    if (device != VK_NULL_HANDLE) {
        readback.destroy(device);
    }
    readback = {};
    context.shutdown();
    device_name.clear();
    feature_flags = 0;
    initialized = false;
}

VulkanOfflineStatus renderVulkanOfflineFrame(
    const VulkanOfflineSceneDesc& scene, const TenonRenderImageDesc& image,
    std::vector<float>& radiance, FrameAovs* aovs, std::string& device_name,
    uint32_t& feature_flags, std::string& error)
{
    VulkanOfflineRenderer renderer;
    if (!renderer.initialize(false, error)) {
        return VulkanOfflineStatus::Unsupported;
    }
    const VulkanOfflineStatus status =
        renderer.render(scene, image, radiance, error, aovs);
    device_name = renderer.deviceName();
    feature_flags = renderer.featureFlags();
    return status;
}

} // namespace tenon::render
