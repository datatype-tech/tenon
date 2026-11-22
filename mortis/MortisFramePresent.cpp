#include "mortis/MortisFrameTracer.h"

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

bool MortisFrameTracer::present(VulkanContext& context,
                                VulkanSwapchain& swapchain,
                                VkExtent2D output_extent, float exposure_ev,
                                std::string& error)
{
    if (!present_pipeline_.compatible(swapchain) &&
        !present_pipeline_.initialize(context, swapchain, error)) {
        return false;
    }
    uint32_t image_index = 0;
    const VkResult acquired = vkAcquireNextImageKHR(
        context.device(), swapchain.handle(), UINT64_MAX, image_available_,
        VK_NULL_HANDLE, &image_index);
    if (acquired != VK_SUCCESS && acquired != VK_SUBOPTIMAL_KHR) {
        error = "vkAcquireNextImageKHR failed";
        return false;
    }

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
    target_.transition(command_buffer_,
                       VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL,
                       VK_ACCESS_SHADER_WRITE_BIT,
                       VK_ACCESS_SHADER_READ_BIT,
                       VK_PIPELINE_STAGE_RAY_TRACING_SHADER_BIT_KHR,
                       VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT);
    present_pipeline_.draw(context, swapchain, command_buffer_, image_index,
                           target_.view(), output_extent, exposure_ev, error);
    if (!error.empty()) {
        return false;
    }
    if (!check(vkEndCommandBuffer(command_buffer_),
               "vkEndCommandBuffer failed", error)) {
        return false;
    }
    VkPipelineStageFlags wait_stage =
        VK_PIPELINE_STAGE_COLOR_ATTACHMENT_OUTPUT_BIT;
    VkSubmitInfo submit{};
    submit.sType = VK_STRUCTURE_TYPE_SUBMIT_INFO;
    submit.waitSemaphoreCount = 1;
    submit.pWaitSemaphores = &image_available_;
    submit.pWaitDstStageMask = &wait_stage;
    submit.commandBufferCount = 1;
    submit.pCommandBuffers = &command_buffer_;
    submit.signalSemaphoreCount = 1;
    submit.pSignalSemaphores = &render_finished_;
    if (!check(vkQueueSubmit(context.graphics_queue(), 1, &submit,
                             VK_NULL_HANDLE),
               "vkQueueSubmit failed", error)) {
        return false;
    }
    VkPresentInfoKHR present_info{};
    present_info.sType = VK_STRUCTURE_TYPE_PRESENT_INFO_KHR;
    present_info.waitSemaphoreCount = 1;
    present_info.pWaitSemaphores = &render_finished_;
    present_info.swapchainCount = 1;
    VkSwapchainKHR handle = swapchain.handle();
    present_info.pSwapchains = &handle;
    present_info.pImageIndices = &image_index;
    const VkResult presented =
        vkQueuePresentKHR(context.graphics_queue(), &present_info);
    if (presented != VK_SUCCESS && presented != VK_SUBOPTIMAL_KHR) {
        error = "vkQueuePresentKHR failed";
        return false;
    }
    output_extent_ = output_extent;
    exposure_ev_ = exposure_ev;
    has_frame_ = true;
    return check(vkQueueWaitIdle(context.graphics_queue()),
                 "vkQueueWaitIdle failed", error);
}
} // namespace tenon::mortis
