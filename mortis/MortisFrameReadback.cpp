#include "mortis/MortisFrameTracer.h"

#include <cstring>
#include <utility>
#include <vector>

#include "render/RenderImageColor.h"
#include "render/RenderImageResolve.h"
#include "render/VulkanContext.h"

namespace tenon::mortis {

bool MortisFrameTracer::copyHdrToHost(VulkanContext& context,
                                      std::string& error)
{
    if (!ensureReadback(context, internal_extent_, error)) {
        return false;
    }
    if (vkResetCommandBuffer(command_buffer_, 0) != VK_SUCCESS) {
        error = "vkResetCommandBuffer failed for the HDR readback";
        return false;
    }
    VkCommandBufferBeginInfo begin{};
    begin.sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO;
    begin.flags = VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT;
    if (vkBeginCommandBuffer(command_buffer_, &begin) != VK_SUCCESS) {
        error = "vkBeginCommandBuffer failed for the HDR readback";
        return false;
    }
    target_.transition(command_buffer_, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL,
                       VK_ACCESS_SHADER_READ_BIT, VK_ACCESS_TRANSFER_READ_BIT,
                       VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT,
                       VK_PIPELINE_STAGE_TRANSFER_BIT);
    target_.copyToBuffer(command_buffer_, hdr_readback_.buffer);
    if (vkEndCommandBuffer(command_buffer_) != VK_SUCCESS) {
        error = "vkEndCommandBuffer failed for the HDR readback";
        return false;
    }
    VkSubmitInfo submit{};
    submit.sType = VK_STRUCTURE_TYPE_SUBMIT_INFO;
    submit.commandBufferCount = 1;
    submit.pCommandBuffers = &command_buffer_;
    if (vkQueueSubmit(context.graphics_queue(), 1, &submit, VK_NULL_HANDLE) !=
            VK_SUCCESS ||
        vkQueueWaitIdle(context.graphics_queue()) != VK_SUCCESS) {
        error = "waiting for the HDR readback failed";
        return false;
    }
    return true;
}

bool MortisFrameTracer::readPixels(VulkanContext& context, void* pixels,
                                   size_t pixel_bytes, uint32_t* out_width,
                                   uint32_t* out_height, std::string& error)
{
    if (!has_frame_ || out_width == nullptr || out_height == nullptr) {
        error = "windowed Mortis frame has no readable pixels";
        return false;
    }
    const size_t bytes = static_cast<size_t>(output_extent_.width) *
                         output_extent_.height * 4u;
    if (pixels == nullptr || pixel_bytes < bytes) {
        error = "windowed Mortis pixel buffer is too small";
        return false;
    }
    if (!copyHdrToHost(context, error)) {
        return false;
    }
    const float* hdr = static_cast<const float*>(hdr_readback_.mapped);
    const std::vector<float> source(
        hdr, hdr + static_cast<size_t>(internal_extent_.width) *
                      internal_extent_.height * 4u);
    std::vector<float> resolved(static_cast<size_t>(output_extent_.width) *
                                output_extent_.height * 4u);
    tenon::render::resolveRadiance(
        source, {internal_extent_.width, internal_extent_.height},
        {output_extent_.width, output_extent_.height}, resolved);
    tenon::render::convertToRgba8(
        resolved.data(),
        static_cast<size_t>(output_extent_.width) * output_extent_.height,
        TENON_RENDER_TONE_MAPPER_PBR_NEUTRAL, exposure_ev_,
        static_cast<unsigned char*>(pixels));
    *out_width = output_extent_.width;
    *out_height = output_extent_.height;
    return true;
}

} // namespace tenon::mortis
