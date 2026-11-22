#include "render/VulkanFrame.h"

#include "render/VulkanConstants.h"
#include "render/VulkanContext.h"
#include "render/VulkanSwapchain.h"

namespace tenon {
namespace {

VkCommandBuffer command_buffer(const std::vector<VkCommandBuffer>& buffers,
                               uint32_t index)
{
    return index < buffers.size() ? buffers[index] : VK_NULL_HANDLE;
}

} // namespace

bool VulkanFrame::initialize(VulkanContext& context, uint32_t image_count,
                             std::string& error)
{
    if (image_count == 0) {
        error = "swapchain has no images";
        return false;
    }

    VkCommandPoolCreateInfo pool_info{};
    pool_info.sType = VK_STRUCTURE_TYPE_COMMAND_POOL_CREATE_INFO;
    pool_info.flags = VK_COMMAND_POOL_CREATE_RESET_COMMAND_BUFFER_BIT;
    pool_info.queueFamilyIndex = context.queue_family();
    if (vkCreateCommandPool(context.device(), &pool_info, nullptr,
                            &command_pool_) != VK_SUCCESS) {
        error = "vkCreateCommandPool failed";
        return false;
    }

    command_buffers_.resize(kMaxFramesInFlight, VK_NULL_HANDLE);
    VkCommandBufferAllocateInfo alloc{};
    alloc.sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_ALLOCATE_INFO;
    alloc.commandPool = command_pool_;
    alloc.level = VK_COMMAND_BUFFER_LEVEL_PRIMARY;
    alloc.commandBufferCount = kMaxFramesInFlight;
    if (vkAllocateCommandBuffers(context.device(), &alloc,
                                 command_buffers_.data()) != VK_SUCCESS) {
        error = "vkAllocateCommandBuffers failed";
        return false;
    }

    image_available_.resize(kMaxFramesInFlight, VK_NULL_HANDLE);
    render_finished_.resize(kMaxFramesInFlight, VK_NULL_HANDLE);
    in_flight_.resize(kMaxFramesInFlight, VK_NULL_HANDLE);

    VkSemaphoreCreateInfo semaphore_info{};
    semaphore_info.sType = VK_STRUCTURE_TYPE_SEMAPHORE_CREATE_INFO;
    VkFenceCreateInfo fence_info{};
    fence_info.sType = VK_STRUCTURE_TYPE_FENCE_CREATE_INFO;
    fence_info.flags = VK_FENCE_CREATE_SIGNALED_BIT;

    for (uint32_t index = 0; index < kMaxFramesInFlight; ++index) {
        if (vkCreateSemaphore(context.device(), &semaphore_info, nullptr,
                              &image_available_[index]) != VK_SUCCESS ||
            vkCreateSemaphore(context.device(), &semaphore_info, nullptr,
                              &render_finished_[index]) != VK_SUCCESS ||
            vkCreateFence(context.device(), &fence_info, nullptr,
                          &in_flight_[index]) != VK_SUCCESS) {
            error = "failed to create frame synchronization";
            return false;
        }
    }
    return true;
}

void VulkanFrame::shutdown(VkDevice device) noexcept
{
    for (VkFence fence : in_flight_) {
        vkDestroyFence(device, fence, nullptr);
    }
    in_flight_.clear();
    for (VkSemaphore semaphore : render_finished_) {
        vkDestroySemaphore(device, semaphore, nullptr);
    }
    render_finished_.clear();
    for (VkSemaphore semaphore : image_available_) {
        vkDestroySemaphore(device, semaphore, nullptr);
    }
    image_available_.clear();
    command_buffers_.clear();
    if (command_pool_ != VK_NULL_HANDLE) {
        vkDestroyCommandPool(device, command_pool_, nullptr);
        command_pool_ = VK_NULL_HANDLE;
    }
    current_frame_ = 0;
}

VkResult VulkanFrame::begin(VulkanContext& context,
                            VulkanSwapchain& swapchain,
                            const float clear_color[4], uint32_t* image_index,
                            std::string& error)
{
    if (image_index == nullptr) {
        error = "null image index";
        return VK_ERROR_INITIALIZATION_FAILED;
    }

    VkDevice device = context.device();
    VkFence fence = in_flight_[current_frame_];
    VkResult wait = vkWaitForFences(device, 1, &fence, VK_TRUE, UINT64_MAX);
    if (wait != VK_SUCCESS) {
        error = "vkWaitForFences failed";
        return wait;
    }

    VkResult acquire = vkAcquireNextImageKHR(
        device, swapchain.handle(), UINT64_MAX,
        image_available_[current_frame_], VK_NULL_HANDLE, image_index);
    if (acquire != VK_SUCCESS) {
        return acquire;
    }

    VkCommandBuffer cmd = command_buffer(command_buffers_, current_frame_);
    if (cmd == VK_NULL_HANDLE) {
        error = "missing command buffer";
        return VK_ERROR_INITIALIZATION_FAILED;
    }

    vkResetCommandBuffer(cmd, 0);
    VkCommandBufferBeginInfo begin_info{};
    begin_info.sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO;
    begin_info.flags = VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT;
    if (vkBeginCommandBuffer(cmd, &begin_info) != VK_SUCCESS) {
        error = "vkBeginCommandBuffer failed";
        return VK_ERROR_INITIALIZATION_FAILED;
    }

    VkClearValue clear{};
    clear.color = {{clear_color[0], clear_color[1], clear_color[2],
                    clear_color[3]}};
    VkRenderPassBeginInfo pass{};
    pass.sType = VK_STRUCTURE_TYPE_RENDER_PASS_BEGIN_INFO;
    pass.renderPass = swapchain.render_pass();
    pass.framebuffer = swapchain.framebuffer(*image_index);
    pass.renderArea.offset = {0, 0};
    pass.renderArea.extent = swapchain.extent();
    pass.clearValueCount = 1;
    pass.pClearValues = &clear;

    vkCmdBeginRenderPass(cmd, &pass, VK_SUBPASS_CONTENTS_INLINE);
    return VK_SUCCESS;
}

bool VulkanFrame::end(VulkanContext& context, VulkanSwapchain& swapchain,
                      uint32_t image_index, VkResult* present_result,
                      std::string& error)
{
    if (present_result == nullptr) {
        error = "null present result";
        return false;
    }

    VkDevice device = context.device();
    VkCommandBuffer cmd = command_buffer(command_buffers_, current_frame_);
    if (cmd == VK_NULL_HANDLE) {
        error = "missing command buffer";
        return false;
    }

    vkCmdEndRenderPass(cmd);
    if (vkEndCommandBuffer(cmd) != VK_SUCCESS) {
        error = "vkEndCommandBuffer failed";
        return false;
    }

    VkSemaphore wait = image_available_[current_frame_];
    VkSemaphore signal = render_finished_[current_frame_];
    VkPipelineStageFlags wait_stage =
        VK_PIPELINE_STAGE_COLOR_ATTACHMENT_OUTPUT_BIT;

    VkSubmitInfo submit{};
    submit.sType = VK_STRUCTURE_TYPE_SUBMIT_INFO;
    submit.waitSemaphoreCount = 1;
    submit.pWaitSemaphores = &wait;
    submit.pWaitDstStageMask = &wait_stage;
    submit.commandBufferCount = 1;
    submit.pCommandBuffers = &cmd;
    submit.signalSemaphoreCount = 1;
    submit.pSignalSemaphores = &signal;

    VkFence fence = in_flight_[current_frame_];
    if (vkResetFences(device, 1, &fence) != VK_SUCCESS) {
        error = "vkResetFences failed";
        return false;
    }
    if (vkQueueSubmit(context.graphics_queue(), 1, &submit, fence) !=
        VK_SUCCESS) {
        // A reset fence without a submission would block the next frame.
        vkDestroyFence(device, fence, nullptr);
        VkFenceCreateInfo signaled{};
        signaled.sType = VK_STRUCTURE_TYPE_FENCE_CREATE_INFO;
        signaled.flags = VK_FENCE_CREATE_SIGNALED_BIT;
        if (vkCreateFence(device, &signaled, nullptr, &fence) == VK_SUCCESS) {
            in_flight_[current_frame_] = fence;
        }
        error = "vkQueueSubmit failed";
        return false;
    }

    VkSwapchainKHR handle = swapchain.handle();
    VkPresentInfoKHR present{};
    present.sType = VK_STRUCTURE_TYPE_PRESENT_INFO_KHR;
    present.waitSemaphoreCount = 1;
    present.pWaitSemaphores = &signal;
    present.swapchainCount = 1;
    present.pSwapchains = &handle;
    present.pImageIndices = &image_index;
    *present_result = vkQueuePresentKHR(context.graphics_queue(), &present);

    current_frame_ = (current_frame_ + 1) % kMaxFramesInFlight;
    return true;
}

} // namespace tenon
