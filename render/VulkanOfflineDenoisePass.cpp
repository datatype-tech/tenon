#include "render/VulkanOfflineDenoisePass.h"

#include "render/VulkanContext.h"
#include "render/VulkanOfflineAov.h"
#include "render/VulkanOfflineDenoiser.h"
#include "render/VulkanOfflineTarget.h"

namespace tenon::render {
namespace {

void bufferBarrier(VkCommandBuffer command, VkBuffer buffer)
{
    VkBufferMemoryBarrier barrier{};
    barrier.sType = VK_STRUCTURE_TYPE_BUFFER_MEMORY_BARRIER;
    barrier.srcAccessMask = VK_ACCESS_SHADER_WRITE_BIT;
    barrier.dstAccessMask = VK_ACCESS_SHADER_READ_BIT;
    barrier.srcQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED;
    barrier.dstQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED;
    barrier.buffer = buffer;
    barrier.offset = 0;
    barrier.size = VK_WHOLE_SIZE;
    vkCmdPipelineBarrier(command, VK_PIPELINE_STAGE_RAY_TRACING_SHADER_BIT_KHR,
                         VK_PIPELINE_STAGE_COMPUTE_SHADER_BIT, 0, 0, nullptr,
                         1, &barrier, 0, nullptr);
}

} // namespace

VulkanOfflineStatus recordGpuDenoise(
    VulkanContext& context, VulkanOfflineDenoiser& denoiser,
    VulkanOfflineTarget& source, VulkanOfflineTarget& output,
    const VulkanOfflineAov& aov, VkCommandBuffer command, VkExtent2D extent,
    VkBuffer destination, std::string& error)
{
    VulkanOfflineStatus status = output.ensure(context, extent, error);
    if (status != VulkanOfflineStatus::Ok) {
        return status;
    }
    if (!denoiser.ready()) {
        status = denoiser.initialize(context, error);
        if (status != VulkanOfflineStatus::Ok) {
            return status;
        }
    }
    source.transition(command, VK_IMAGE_LAYOUT_GENERAL,
                      VK_ACCESS_SHADER_WRITE_BIT | VK_ACCESS_TRANSFER_READ_BIT,
                      VK_ACCESS_SHADER_READ_BIT,
                      VK_PIPELINE_STAGE_ALL_COMMANDS_BIT,
                      VK_PIPELINE_STAGE_COMPUTE_SHADER_BIT);
    output.transition(command, VK_IMAGE_LAYOUT_GENERAL, 0,
                      VK_ACCESS_SHADER_WRITE_BIT,
                      VK_PIPELINE_STAGE_ALL_COMMANDS_BIT,
                      VK_PIPELINE_STAGE_COMPUTE_SHADER_BIT);
    bufferBarrier(command, aov.buffer(0));
    bufferBarrier(command, aov.buffer(1));
    bufferBarrier(command, aov.buffer(2));
    status = denoiser.record(context, command, extent, source.view(),
                             aov.buffer(0), aov.buffer(1), aov.buffer(2),
                             output.view(), error);
    if (status != VulkanOfflineStatus::Ok) {
        return status;
    }
    output.transition(command, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL,
                      VK_ACCESS_SHADER_WRITE_BIT, VK_ACCESS_TRANSFER_READ_BIT,
                      VK_PIPELINE_STAGE_COMPUTE_SHADER_BIT,
                      VK_PIPELINE_STAGE_TRANSFER_BIT);
    output.copyToBuffer(command, destination);
    source.transition(command, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL,
                      VK_ACCESS_SHADER_READ_BIT, 0,
                      VK_PIPELINE_STAGE_COMPUTE_SHADER_BIT,
                      VK_PIPELINE_STAGE_BOTTOM_OF_PIPE_BIT);
    return VulkanOfflineStatus::Ok;
}

} // namespace tenon::render
