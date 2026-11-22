#include "mortis/MortisPresentPipeline.h"

#include "render/VulkanContext.h"
#include "render/VulkanSwapchain.h"

namespace tenon::mortis {
namespace {

struct PresentPushConstants {
    float extent[2];
    float exposure;
    float encode_srgb;
};

bool isSrgb(VkFormat format)
{
    return format == VK_FORMAT_B8G8R8A8_SRGB ||
           format == VK_FORMAT_R8G8B8A8_SRGB;
}

} // namespace

bool MortisPresentPipeline::initialize(VulkanContext& context,
                                       VulkanSwapchain& swapchain,
                                       std::string& error)
{
    shutdown(context.device());
    if (!createDescriptors(context.device(), error) ||
        !createPipeline(context, swapchain, error)) {
        shutdown(context.device());
        return false;
    }
    render_pass_ = swapchain.render_pass();
    format_ = swapchain.format();
    return true;
}

void MortisPresentPipeline::shutdown(VkDevice device) noexcept
{
    if (device != VK_NULL_HANDLE) {
        if (descriptor_pool_ != VK_NULL_HANDLE) {
            vkDestroyDescriptorPool(device, descriptor_pool_, nullptr);
        }
        if (pipeline_ != VK_NULL_HANDLE) {
            vkDestroyPipeline(device, pipeline_, nullptr);
        }
        if (pipeline_layout_ != VK_NULL_HANDLE) {
            vkDestroyPipelineLayout(device, pipeline_layout_, nullptr);
        }
        if (descriptor_layout_ != VK_NULL_HANDLE) {
            vkDestroyDescriptorSetLayout(device, descriptor_layout_, nullptr);
        }
        if (sampler_ != VK_NULL_HANDLE) {
            vkDestroySampler(device, sampler_, nullptr);
        }
    }
    render_pass_ = VK_NULL_HANDLE;
    format_ = VK_FORMAT_UNDEFINED;
    descriptor_layout_ = VK_NULL_HANDLE;
    pipeline_layout_ = VK_NULL_HANDLE;
    pipeline_ = VK_NULL_HANDLE;
    sampler_ = VK_NULL_HANDLE;
    descriptor_pool_ = VK_NULL_HANDLE;
}

bool MortisPresentPipeline::compatible(
    const VulkanSwapchain& swapchain) const noexcept
{
    return pipeline_ != VK_NULL_HANDLE && format_ == swapchain.format() &&
           render_pass_ == swapchain.render_pass();
}

void MortisPresentPipeline::draw(
    VulkanContext& context, VulkanSwapchain& swapchain,
    VkCommandBuffer command, uint32_t image_index, VkImageView radiance,
    VkExtent2D extent, float exposure_ev, std::string& error) const
{
    if (vkResetDescriptorPool(context.device(), descriptor_pool_, 0) !=
        VK_SUCCESS) {
        error = "vkResetDescriptorPool failed for the present pass";
        return;
    }
    VkDescriptorSetAllocateInfo allocation{};
    allocation.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_ALLOCATE_INFO;
    allocation.descriptorPool = descriptor_pool_;
    allocation.descriptorSetCount = 1;
    allocation.pSetLayouts = &descriptor_layout_;
    VkDescriptorSet descriptor_set = VK_NULL_HANDLE;
    if (vkAllocateDescriptorSets(context.device(), &allocation,
                                 &descriptor_set) != VK_SUCCESS) {
        error = "vkAllocateDescriptorSets failed for the present pass";
        return;
    }
    VkDescriptorImageInfo image{};
    image.imageView = radiance;
    image.imageLayout = VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL;
    image.sampler = sampler_;
    VkWriteDescriptorSet write{};
    write.sType = VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET;
    write.dstSet = descriptor_set;
    write.dstBinding = 0;
    write.descriptorCount = 1;
    write.descriptorType = VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER;
    write.pImageInfo = &image;
    vkUpdateDescriptorSets(context.device(), 1, &write, 0, nullptr);

    VkClearValue clear{};
    VkRenderPassBeginInfo pass{};
    pass.sType = VK_STRUCTURE_TYPE_RENDER_PASS_BEGIN_INFO;
    pass.renderPass = swapchain.render_pass();
    pass.framebuffer = swapchain.framebuffer(image_index);
    pass.renderArea.offset = {0, 0};
    pass.renderArea.extent = extent;
    pass.clearValueCount = 1;
    pass.pClearValues = &clear;
    vkCmdBeginRenderPass(command, &pass, VK_SUBPASS_CONTENTS_INLINE);
    VkViewport viewport{};
    viewport.width = static_cast<float>(extent.width);
    viewport.height = static_cast<float>(extent.height);
    viewport.maxDepth = 1.0f;
    VkRect2D scissor{{0, 0}, extent};
    vkCmdSetViewport(command, 0, 1, &viewport);
    vkCmdSetScissor(command, 0, 1, &scissor);
    vkCmdBindPipeline(command, VK_PIPELINE_BIND_POINT_GRAPHICS, pipeline_);
    vkCmdBindDescriptorSets(command, VK_PIPELINE_BIND_POINT_GRAPHICS,
                            pipeline_layout_, 0, 1, &descriptor_set, 0,
                            nullptr);
    PresentPushConstants push{};
    push.extent[0] = static_cast<float>(extent.width);
    push.extent[1] = static_cast<float>(extent.height);
    push.exposure = exposure_ev;
    push.encode_srgb = isSrgb(format_) ? 0.0f : 1.0f;
    vkCmdPushConstants(command, pipeline_layout_,
                       VK_SHADER_STAGE_FRAGMENT_BIT, 0,
                       static_cast<uint32_t>(sizeof(push)), &push);
    vkCmdDraw(command, 3, 1, 0, 0);
    vkCmdEndRenderPass(command);
    error.clear();
}

} // namespace tenon::mortis
