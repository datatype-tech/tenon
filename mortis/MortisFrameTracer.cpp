#include "mortis/MortisFrameTracer.h"

#include "mortis/MortisFrameCopy.h"
#include "render/VulkanContext.h"
#include "render/VulkanSwapchain.h"

namespace tenon::mortis {
namespace {

bool check(VkResult result, const char* message, std::string& error)
{
    if (result != VK_SUCCESS) {
        error = message;
        return false;
    }
    return true;
}

} // namespace

bool MortisFrameTracer::initialize(VulkanContext& context,
                                   VulkanSwapchain& swapchain,
                                   std::string& error)
{
    const render::VulkanOfflineStatus pipeline_status =
        pipeline_.initialize(context, error);
    if (pipeline_status != render::VulkanOfflineStatus::Ok) {
        return false;
    }
    if (!present_pipeline_.initialize(context, swapchain, error)) {
        shutdown(context.device());
        return false;
    }
    VkCommandPoolCreateInfo pool{};
    pool.sType = VK_STRUCTURE_TYPE_COMMAND_POOL_CREATE_INFO;
    pool.flags = VK_COMMAND_POOL_CREATE_RESET_COMMAND_BUFFER_BIT;
    pool.queueFamilyIndex = context.queue_family();
    if (!check(vkCreateCommandPool(context.device(), &pool, nullptr,
                                  &command_pool_),
               "vkCreateCommandPool failed", error)) {
        shutdown(context.device());
        return false;
    }
    VkCommandBufferAllocateInfo allocation{};
    allocation.sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_ALLOCATE_INFO;
    allocation.commandPool = command_pool_;
    allocation.level = VK_COMMAND_BUFFER_LEVEL_PRIMARY;
    allocation.commandBufferCount = 1;
    if (!check(vkAllocateCommandBuffers(context.device(), &allocation,
                                        &command_buffer_),
               "vkAllocateCommandBuffers failed", error)) {
        shutdown(context.device());
        return false;
    }
    VkSemaphoreCreateInfo semaphore{};
    semaphore.sType = VK_STRUCTURE_TYPE_SEMAPHORE_CREATE_INFO;
    if (!check(vkCreateSemaphore(context.device(), &semaphore, nullptr,
                                 &image_available_),
               "vkCreateSemaphore failed", error) ||
        !check(vkCreateSemaphore(context.device(), &semaphore, nullptr,
                                 &render_finished_),
               "vkCreateSemaphore failed", error)) {
        shutdown(context.device());
        return false;
    }
    internal_extent_ = swapchain.extent();
    output_extent_ = internal_extent_;
    return true;
}

void MortisFrameTracer::shutdown(VkDevice device) noexcept
{
    if (device != VK_NULL_HANDLE) {
        vkDeviceWaitIdle(device);
    }
    present_pipeline_.shutdown(device);
    pipeline_.shutdown(device);
    target_.shutdown(device);
    aov_.shutdown(device);
    history_.shutdown(device);
    scene_.shutdown(device);
    if (device != VK_NULL_HANDLE) {
        hdr_readback_.destroy(device);
        if (render_finished_ != VK_NULL_HANDLE) {
            vkDestroySemaphore(device, render_finished_, nullptr);
        }
        if (image_available_ != VK_NULL_HANDLE) {
            vkDestroySemaphore(device, image_available_, nullptr);
        }
        if (command_pool_ != VK_NULL_HANDLE) {
            vkDestroyCommandPool(device, command_pool_, nullptr);
        }
    }
    render_finished_ = VK_NULL_HANDLE;
    image_available_ = VK_NULL_HANDLE;
    command_pool_ = VK_NULL_HANDLE;
    command_buffer_ = VK_NULL_HANDLE;
    internal_extent_ = {};
    output_extent_ = {};
    has_frame_ = false;
}

bool MortisFrameTracer::ensureReadback(VulkanContext& context,
                                       VkExtent2D internal_extent,
                                       std::string& error)
{
    const VkDeviceSize hdr_bytes =
        static_cast<VkDeviceSize>(internal_extent.width) *
        internal_extent.height * 4u * sizeof(float);
    if (hdr_readback_.buffer != VK_NULL_HANDLE && hdr_readback_.size >= hdr_bytes) {
        return true;
    }
    hdr_readback_.destroy(context.device());
    if (!createHostVisibleBuffer(context.physical_device(), context.device(),
                                 hdr_bytes, VK_BUFFER_USAGE_TRANSFER_DST_BIT,
                                 hdr_readback_, error)) {
        return false;
    }
    return true;
}

bool MortisFrameTracer::trace(VulkanContext& context,
                              const TenonRenderImageDesc& image,
                              std::string& error)
{
    const VkExtent2D extent{image.extent.width, image.extent.height};
    if (vkResetCommandBuffer(command_buffer_, 0) != VK_SUCCESS) {
        error = "vkResetCommandBuffer failed";
        return false;
    }
    VkCommandBufferBeginInfo begin{};
    begin.sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO;
    begin.flags = VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT;
    if (!check(vkBeginCommandBuffer(command_buffer_, &begin),
               "vkBeginCommandBuffer failed", error)) {
        return false;
    }
    target_.transition(command_buffer_, VK_IMAGE_LAYOUT_GENERAL, 0,
                       VK_ACCESS_SHADER_WRITE_BIT,
                       VK_PIPELINE_STAGE_ALL_COMMANDS_BIT,
                       VK_PIPELINE_STAGE_RAY_TRACING_SHADER_BIT_KHR);
    history_.transition(command_buffer_, VK_IMAGE_LAYOUT_GENERAL, 0,
                        VK_ACCESS_SHADER_READ_BIT,
                        VK_PIPELINE_STAGE_ALL_COMMANDS_BIT,
                        VK_PIPELINE_STAGE_RAY_TRACING_SHADER_BIT_KHR);
    const VkClearColorValue clear{};
    history_.clear(command_buffer_, clear, VK_ACCESS_SHADER_READ_BIT,
                   VK_PIPELINE_STAGE_ALL_COMMANDS_BIT);
    pipeline_.trace(command_buffer_, extent, scene_.camera());
    target_.transition(command_buffer_,
                       VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL,
                       VK_ACCESS_SHADER_WRITE_BIT,
                       VK_ACCESS_TRANSFER_READ_BIT,
                       VK_PIPELINE_STAGE_RAY_TRACING_SHADER_BIT_KHR,
                       VK_PIPELINE_STAGE_TRANSFER_BIT);
    history_.transition(command_buffer_,
                        VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL,
                        VK_ACCESS_SHADER_READ_BIT,
                        VK_ACCESS_TRANSFER_WRITE_BIT,
                        VK_PIPELINE_STAGE_RAY_TRACING_SHADER_BIT_KHR,
                        VK_PIPELINE_STAGE_TRANSFER_BIT);
    history_.copyFrom(command_buffer_, target_.image(), extent);
    history_.transition(command_buffer_, VK_IMAGE_LAYOUT_GENERAL,
                        VK_ACCESS_TRANSFER_WRITE_BIT,
                        VK_ACCESS_SHADER_READ_BIT,
                        VK_PIPELINE_STAGE_TRANSFER_BIT,
                        VK_PIPELINE_STAGE_RAY_TRACING_SHADER_BIT_KHR);
    if (!check(vkEndCommandBuffer(command_buffer_),
               "vkEndCommandBuffer failed", error)) {
        return false;
    }
    VkSubmitInfo submit{};
    submit.sType = VK_STRUCTURE_TYPE_SUBMIT_INFO;
    submit.commandBufferCount = 1;
    submit.pCommandBuffers = &command_buffer_;
    if (!check(vkQueueSubmit(context.graphics_queue(), 1, &submit,
                             VK_NULL_HANDLE),
               "vkQueueSubmit failed", error) ||
        !check(vkQueueWaitIdle(context.graphics_queue()),
               "vkQueueWaitIdle failed", error)) {
        return false;
    }
    return true;
}

bool MortisFrameTracer::render(VulkanContext& context,
                               VulkanSwapchain& swapchain,
                               const render::VulkanOfflineSceneDesc& scene,
                               const TenonRenderImageDesc& image,
                               float exposure_ev, std::string& error)
{
    if (image.extent.width == 0 || image.extent.height == 0) {
        error = "windowed frame requires a non-zero extent";
        return false;
    }
    const render::VulkanOfflineStatus build_status =
        scene_.build(context, scene, image, error);
    if (build_status != render::VulkanOfflineStatus::Ok) {
        return false;
    }
    const render::VulkanOfflineStatus target_status = target_.ensure(
        context, {image.extent.width, image.extent.height}, error);
    if (target_status != render::VulkanOfflineStatus::Ok) {
        return false;
    }
    const render::VulkanOfflineStatus aov_status = aov_.ensure(
        context, {image.extent.width, image.extent.height}, 0, error);
    if (aov_status != render::VulkanOfflineStatus::Ok) {
        return false;
    }
    const render::VulkanOfflineStatus history_status = history_.ensure(
        context, {image.extent.width, image.extent.height}, error);
    if (history_status != render::VulkanOfflineStatus::Ok) {
        return false;
    }
    const render::VulkanOfflineStatus pipeline_status =
        pipeline_.update(context, scene_, target_, aov_, history_, error);
    if (pipeline_status != render::VulkanOfflineStatus::Ok) {
        return false;
    }
    const bool output_zero = image.output_extent.width == 0 &&
                             image.output_extent.height == 0;
    const VkExtent2D output = output_zero
                                  ? swapchain.extent()
                                  : VkExtent2D{image.output_extent.width,
                                               image.output_extent.height};
    if (output.width != swapchain.extent().width ||
        output.height != swapchain.extent().height) {
        error = "windowed output extent must match the swapchain";
        return false;
    }
    return trace(context, image, error) &&
           present(context, swapchain, output, exposure_ev, error);
}

} // namespace tenon::mortis
