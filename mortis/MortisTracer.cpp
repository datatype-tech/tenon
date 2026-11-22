#include "mortis/MortisTracer.h"

#include "mortis/JoineryGraph.h"
#include "mortis/MortisFrameCopy.h"
#include "render/VulkanContext.h"
#include "render/VulkanSwapchain.h"

namespace tenon::mortis {
namespace {

bool check(VkResult result, const char* what, std::string& error)
{
    if (result != VK_SUCCESS) {
        error = what;
        return false;
    }
    return true;
}

bool dryFitJoinery(VulkanSwapchain& swapchain, const MortisTarget& target,
                   std::string& message)
{
    JoineryGraph graph;
    const int scene = graph.addResource(
        {JoineryKind::AccelerationStructure, VK_FORMAT_UNDEFINED, {}, 0});
    const int radiance = graph.addResource(
        {JoineryKind::Image, target.format(), target.extent(),
         VK_IMAGE_USAGE_STORAGE_BIT | VK_IMAGE_USAGE_TRANSFER_SRC_BIT});
    const int present = graph.addResource(
        {JoineryKind::Image, swapchain.format(), swapchain.extent(),
         VK_IMAGE_USAGE_TRANSFER_DST_BIT});

    const JoineryShoulder scene_shoulder{
        JoineryKind::AccelerationStructure, VK_FORMAT_UNDEFINED, {}, 0};
    const JoineryShoulder radiance_shoulder{
        JoineryKind::Image, target.format(), target.extent(),
        VK_IMAGE_USAGE_STORAGE_BIT};
    const JoineryShoulder transfer_shoulder{
        JoineryKind::Image, target.format(), target.extent(),
        VK_IMAGE_USAGE_TRANSFER_SRC_BIT};
    const JoineryShoulder present_shoulder{
        JoineryKind::Image, swapchain.format(), swapchain.extent(),
        VK_IMAGE_USAGE_TRANSFER_DST_BIT};

    graph.addPass("BuildScene", {{JoineryRole::Tenon, scene, scene_shoulder}});
    graph.addPass("TraceRays", {{JoineryRole::Mortise, scene, scene_shoulder},
                                {JoineryRole::Tenon, radiance,
                                 radiance_shoulder}});
    graph.addPass("Present", {{JoineryRole::Mortise, radiance,
                               transfer_shoulder},
                              {JoineryRole::Tenon, present, present_shoulder}});

    const JoineryFitting fitting = graph.dryFit(message);
    if (fitting != JoineryFitting::Fitted) {
        message = "Mortis joinery dry fit failed: " + message;
        return false;
    }
    return true;
}

} // namespace

bool MortisTracer::initialize(VulkanContext& context,
                              VulkanSwapchain& swapchain,
                              uint32_t max_ray_recursion,
                              std::string& error)
{
    if (!context.rayTracingEnabled()) {
        error = "device does not have ray tracing enabled";
        return false;
    }
    if (!createFrameObjects(context, error)) {
        return false;
    }
    if (!scene_.initialize(context, error)) {
        shutdown(context.device());
        return false;
    }
    if (!target_.initialize(context, swapchain.extent(), error)) {
        shutdown(context.device());
        return false;
    }
    if (!dryFitJoinery(swapchain, target_, error)) {
        shutdown(context.device());
        return false;
    }
    if (!pipeline_.initialize(context, scene_.topLevel(), target_,
                              max_ray_recursion, error)) {
        shutdown(context.device());
        return false;
    }
    return true;
}

void MortisTracer::shutdown(VkDevice device) noexcept
{
    if (device != VK_NULL_HANDLE) {
        vkDeviceWaitIdle(device);
    }
    pipeline_.shutdown(device);
    target_.shutdown(device);
    scene_.shutdown(device);
    if (fence_ != VK_NULL_HANDLE) {
        vkDestroyFence(device, fence_, nullptr);
        fence_ = VK_NULL_HANDLE;
    }
    if (render_finished_ != VK_NULL_HANDLE) {
        vkDestroySemaphore(device, render_finished_, nullptr);
        render_finished_ = VK_NULL_HANDLE;
    }
    if (image_available_ != VK_NULL_HANDLE) {
        vkDestroySemaphore(device, image_available_, nullptr);
        image_available_ = VK_NULL_HANDLE;
    }
    if (command_pool_ != VK_NULL_HANDLE) {
        vkDestroyCommandPool(device, command_pool_, nullptr);
        command_pool_ = VK_NULL_HANDLE;
        command_buffer_ = VK_NULL_HANDLE;
    }
}

bool MortisTracer::createFrameObjects(VulkanContext& context,
                                      std::string& error)
{
    VkCommandPoolCreateInfo pool_info{};
    pool_info.sType = VK_STRUCTURE_TYPE_COMMAND_POOL_CREATE_INFO;
    pool_info.flags = VK_COMMAND_POOL_CREATE_RESET_COMMAND_BUFFER_BIT;
    pool_info.queueFamilyIndex = context.queue_family();
    if (!check(vkCreateCommandPool(context.device(), &pool_info, nullptr,
                                   &command_pool_),
               "failed to create Mortis command pool", error)) {
        return false;
    }
    VkCommandBufferAllocateInfo allocate{};
    allocate.sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_ALLOCATE_INFO;
    allocate.commandPool = command_pool_;
    allocate.level = VK_COMMAND_BUFFER_LEVEL_PRIMARY;
    allocate.commandBufferCount = 1;
    if (!check(vkAllocateCommandBuffers(context.device(), &allocate,
                                        &command_buffer_),
               "failed to allocate Mortis command buffer", error)) {
        return false;
    }

    VkSemaphoreCreateInfo semaphore{};
    semaphore.sType = VK_STRUCTURE_TYPE_SEMAPHORE_CREATE_INFO;
    VkFenceCreateInfo fence{};
    fence.sType = VK_STRUCTURE_TYPE_FENCE_CREATE_INFO;
    fence.flags = VK_FENCE_CREATE_SIGNALED_BIT;
    return check(vkCreateSemaphore(context.device(), &semaphore, nullptr,
                                   &image_available_),
                 "failed to create image-available semaphore", error) &&
           check(vkCreateSemaphore(context.device(), &semaphore, nullptr,
                                   &render_finished_),
                 "failed to create render-finished semaphore", error) &&
           check(vkCreateFence(context.device(), &fence, nullptr, &fence_),
                 "failed to create Mortis fence", error);
}

bool MortisTracer::recreateAll(VulkanContext& context,
                               VulkanSwapchain& swapchain,
                               VkExtent2D desired_extent,
                               std::string& error)
{
    if (desired_extent.width == 0 || desired_extent.height == 0) {
        error = "window has no drawable area";
        return false;
    }
    vkDeviceWaitIdle(context.device());
    if (!swapchain.recreate(context, desired_extent.width,
                            desired_extent.height, true, error)) {
        return false;
    }
    if (!target_.resize(context, swapchain.extent(), error)) {
        return false;
    }
    if (!dryFitJoinery(swapchain, target_, error)) {
        return false;
    }
    pipeline_.updateTarget(context.device(), target_);
    return true;
}

bool MortisTracer::trace(VulkanContext& context, VulkanSwapchain& swapchain,
                         VkExtent2D desired_extent, std::string& error)
{
    if (desired_extent.width == 0 || desired_extent.height == 0) {
        return true;
    }
    if (swapchain.extent().width != desired_extent.width ||
        swapchain.extent().height != desired_extent.height) {
        if (!recreateAll(context, swapchain, desired_extent, error)) {
            return false;
        }
    }

    if (!check(vkWaitForFences(context.device(), 1, &fence_, VK_TRUE,
                               UINT64_MAX),
               "vkWaitForFences failed", error)) {
        return false;
    }

    uint32_t image_index = 0;
    VkResult acquire = vkAcquireNextImageKHR(
        context.device(), swapchain.handle(), UINT64_MAX, image_available_,
        VK_NULL_HANDLE, &image_index);
    if (acquire == VK_ERROR_OUT_OF_DATE_KHR) {
        if (!recreateAll(context, swapchain, desired_extent, error)) {
            return false;
        }
        return trace(context, swapchain, desired_extent, error);
    }
    if (acquire != VK_SUCCESS && acquire != VK_SUBOPTIMAL_KHR) {
        error = "vkAcquireNextImageKHR failed";
        return false;
    }

    vkResetCommandBuffer(command_buffer_, 0);
    VkCommandBufferBeginInfo begin{};
    begin.sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO;
    begin.flags = VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT;
    if (!check(vkBeginCommandBuffer(command_buffer_, &begin),
               "vkBeginCommandBuffer failed", error)) {
        return false;
    }

    target_.transition(command_buffer_, VK_IMAGE_LAYOUT_GENERAL,
                       VK_ACCESS_MEMORY_READ_BIT, VK_ACCESS_SHADER_WRITE_BIT,
                       VK_PIPELINE_STAGE_ALL_COMMANDS_BIT,
                       VK_PIPELINE_STAGE_RAY_TRACING_SHADER_BIT_KHR);
    pipeline_.trace(command_buffer_, target_.extent());
    target_.transition(command_buffer_, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL,
                       VK_ACCESS_SHADER_WRITE_BIT, VK_ACCESS_TRANSFER_READ_BIT,
                       VK_PIPELINE_STAGE_RAY_TRACING_SHADER_BIT_KHR,
                       VK_PIPELINE_STAGE_TRANSFER_BIT);

    const VkImage swapchain_image = swapchain.image(image_index);
    transitionSwapchain(command_buffer_, swapchain_image,
                        VK_IMAGE_LAYOUT_UNDEFINED,
                        VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, 0,
                        VK_ACCESS_TRANSFER_WRITE_BIT,
                        VK_PIPELINE_STAGE_TOP_OF_PIPE_BIT,
                        VK_PIPELINE_STAGE_TRANSFER_BIT);
    copyRadiance(command_buffer_, target_, swapchain, image_index);
    transitionSwapchain(command_buffer_, swapchain_image,
                        VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL,
                        VK_IMAGE_LAYOUT_PRESENT_SRC_KHR,
                        VK_ACCESS_TRANSFER_WRITE_BIT, 0,
                        VK_PIPELINE_STAGE_TRANSFER_BIT,
                        VK_PIPELINE_STAGE_BOTTOM_OF_PIPE_BIT);

    if (!check(vkEndCommandBuffer(command_buffer_),
               "vkEndCommandBuffer failed", error)) {
        return false;
    }

    VkSubmitInfo submit{};
    submit.sType = VK_STRUCTURE_TYPE_SUBMIT_INFO;
    VkPipelineStageFlags wait_stage = VK_PIPELINE_STAGE_ALL_COMMANDS_BIT;
    submit.waitSemaphoreCount = 1;
    submit.pWaitSemaphores = &image_available_;
    submit.pWaitDstStageMask = &wait_stage;
    submit.commandBufferCount = 1;
    submit.pCommandBuffers = &command_buffer_;
    submit.signalSemaphoreCount = 1;
    submit.pSignalSemaphores = &render_finished_;
    if (!check(vkResetFences(context.device(), 1, &fence_),
               "vkResetFences failed", error) ||
        !check(vkQueueSubmit(context.graphics_queue(), 1, &submit, fence_),
               "vkQueueSubmit failed", error)) {
        return false;
    }

    VkPresentInfoKHR present{};
    present.sType = VK_STRUCTURE_TYPE_PRESENT_INFO_KHR;
    present.waitSemaphoreCount = 1;
    present.pWaitSemaphores = &render_finished_;
    present.swapchainCount = 1;
    VkSwapchainKHR handle = swapchain.handle();
    present.pSwapchains = &handle;
    present.pImageIndices = &image_index;
    const VkResult presented =
        vkQueuePresentKHR(context.graphics_queue(), &present);
    if (presented == VK_ERROR_OUT_OF_DATE_KHR ||
        presented == VK_SUBOPTIMAL_KHR) {
        return recreateAll(context, swapchain, desired_extent, error);
    }
    if (presented != VK_SUCCESS) {
        error = "vkQueuePresentKHR failed";
        return false;
    }
    return true;
}

} // namespace tenon::mortis
